import { MODEL_ERROR_CODES } from "@osva-ai/contracts";
import type { ModelProvider } from "@osva-ai/contracts";
import type {
  ModelConnectivityProbeFailureDiagnostics,
  ModelConnectivityVerificationFailureStage,
} from "@osva/domain";
import {
  classifyProviderOperatorFailure,
  presentModelProviderOperatorFailure,
} from "@osva/domain";
import {
  ModelGatewayError,
  type ModelProviderAdapter,
  type ProviderGenerateTextResult,
} from "@osva/model-gateway";

/** Primary connectivity probe output budget. */
export const MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS = 1024;

/** Single retry budget when the primary attempt exhausts output tokens only. */
export const MODEL_PROVIDER_CONNECTIVITY_PROBE_RETRY_MAX_OUTPUT_TOKENS = 4096;

export const MODEL_PROVIDER_CONNECTIVITY_PROBE_USER_MESSAGE =
  "Reply with exactly: ok" as const;

/** @deprecated Use {@link ModelConnectivityProbeFailureDiagnostics} from `@osva/domain`. */
export type ModelProviderConnectivityProbeFailureDiagnostics =
  ModelConnectivityProbeFailureDiagnostics;

export type ModelProviderConnectivityProbeResult =
  | {
      readonly ok: true;
      readonly durationMs: number;
      readonly providerRequestId?: string;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly durationMs: number;
      readonly diagnostics: ModelConnectivityProbeFailureDiagnostics;
    };

type ProbeAttemptFailure = {
  readonly ok: false;
  readonly code: string;
  readonly diagnostics: Omit<
    ModelConnectivityProbeFailureDiagnostics,
    "attemptedMaxOutputTokens" | "retryAttemptedMaxOutputTokens"
  >;
};

export async function runModelProviderConnectivityProbe(input: {
  readonly adapter: ModelProviderAdapter;
  readonly provider: ModelProvider;
  readonly model: string;
  readonly signal: AbortSignal;
}): Promise<ModelProviderConnectivityProbeResult> {
  const startedAt = performance.now();
  const model = input.model.trim();
  const primaryBudget = MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS;

  const primary = await runConnectivityProbeAttempt({
    adapter: input.adapter,
    provider: input.provider,
    model,
    signal: input.signal,
    maxOutputTokens: primaryBudget,
  });

  if (primary.ok) {
    return {
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
      providerRequestId: primary.providerRequestId,
    };
  }

  if (!shouldRetryForOutputTokenExhaustion(primary)) {
    return finalizeProbeFailure(startedAt, primary, {
      attemptedMaxOutputTokens: primaryBudget,
    });
  }

  const retryBudget = MODEL_PROVIDER_CONNECTIVITY_PROBE_RETRY_MAX_OUTPUT_TOKENS;
  const retry = await runConnectivityProbeAttempt({
    adapter: input.adapter,
    provider: input.provider,
    model,
    signal: input.signal,
    maxOutputTokens: retryBudget,
  });

  if (retry.ok) {
    return {
      ok: true,
      durationMs: Math.round(performance.now() - startedAt),
      providerRequestId: retry.providerRequestId,
    };
  }

  return finalizeProbeFailure(startedAt, retry, {
    attemptedMaxOutputTokens: primaryBudget,
    retryAttemptedMaxOutputTokens: retryBudget,
  });
}

async function runConnectivityProbeAttempt(input: {
  readonly adapter: ModelProviderAdapter;
  readonly provider: ModelProvider;
  readonly model: string;
  readonly signal: AbortSignal;
  readonly maxOutputTokens: number;
}): Promise<
  | { readonly ok: true; readonly providerRequestId?: string }
  | ProbeAttemptFailure
> {
  try {
    const response = await input.adapter.generateText({
      model: input.model,
      messages: [
        {
          role: "user",
          content: MODEL_PROVIDER_CONNECTIVITY_PROBE_USER_MESSAGE,
        },
      ],
      maxOutputTokens: input.maxOutputTokens,
      signal: input.signal,
    });
    const validation = validateConnectivityInferenceOutput(response);
    if (!validation.ok) {
      return {
        ok: false,
        code: MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        diagnostics: {
          failureStage: "output_validation",
          provider: input.provider,
          model: input.model,
          providerRequestId: response.providerRequestId,
          stopReason: response.providerFinishReason,
          inputTokens: response.usage?.inputTokens,
          outputTokens: response.usage?.outputTokens,
          validationFailureField: validation.field,
          durationMs: 0,
        },
      };
    }
    return {
      ok: true,
      providerRequestId: response.providerRequestId,
    };
  } catch (error) {
    if (error instanceof ModelGatewayError) {
      return {
        ok: false,
        code: error.code,
        diagnostics: diagnosticsFromModelGatewayError({
          error,
          provider: input.provider,
          model: input.model,
        }),
      };
    }
    return {
      ok: false,
      code: MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
      diagnostics: {
        failureStage: "provider_request",
        provider: input.provider,
        model: input.model,
        durationMs: 0,
      },
    };
  }
}

function finalizeProbeFailure(
  startedAt: number,
  failure: ProbeAttemptFailure,
  budgets: {
    readonly attemptedMaxOutputTokens: number;
    readonly retryAttemptedMaxOutputTokens?: number;
  },
): ModelProviderConnectivityProbeResult {
  const durationMs = Math.round(performance.now() - startedAt);
  return {
    ok: false,
    code: failure.code,
    durationMs,
    diagnostics: {
      ...failure.diagnostics,
      attemptedMaxOutputTokens: budgets.attemptedMaxOutputTokens,
      ...(budgets.retryAttemptedMaxOutputTokens === undefined
        ? {}
        : {
            retryAttemptedMaxOutputTokens:
              budgets.retryAttemptedMaxOutputTokens,
          }),
      durationMs,
    },
  };
}

function shouldRetryForOutputTokenExhaustion(
  failure: ProbeAttemptFailure,
): boolean {
  if (isNonRetryableProviderFailure(failure.code)) {
    return false;
  }
  return (
    failure.code === MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE &&
    failure.diagnostics.validationFailureField === "max_output_tokens"
  );
}

function isNonRetryableProviderFailure(code: string): boolean {
  return (
    code === MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR ||
    code === MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED ||
    code === MODEL_ERROR_CODES.MODEL_INVALID_REQUEST ||
    code === MODEL_ERROR_CODES.MODEL_RATE_LIMITED ||
    code === MODEL_ERROR_CODES.MODEL_NOT_FOUND ||
    code === MODEL_ERROR_CODES.MODEL_CONTENT_BLOCKED ||
    code === MODEL_ERROR_CODES.MODEL_CACHE_UNAUTHORIZED ||
    code === MODEL_ERROR_CODES.MODEL_CANCELLED
  );
}

function validateConnectivityInferenceOutput(
  response: ProviderGenerateTextResult,
): { readonly ok: true } | { readonly ok: false; readonly field: string } {
  const text = response.text?.trim() ?? "";
  const toolCalls = response.toolCalls?.length ?? 0;
  if (toolCalls > 0 || text.length > 0) {
    return { ok: true };
  }
  if (response.finishReason === "blocked") {
    return { ok: true };
  }
  if (response.finishReason === "length") {
    return { ok: false, field: "max_output_tokens" };
  }
  return { ok: false, field: "text" };
}

function diagnosticsFromModelGatewayError(input: {
  readonly error: ModelGatewayError;
  readonly provider: ModelProvider;
  readonly model: string;
}): ProbeAttemptFailure["diagnostics"] {
  const stage: ModelConnectivityVerificationFailureStage =
    input.error.code === MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE
      ? "response_normalization"
      : "provider_request";

  return {
    failureStage: stage,
    provider: input.provider,
    model: input.model,
    providerRequestId: input.error.providerRequestId,
    providerHttpStatus: input.error.providerStatusCode,
    providerErrorType: input.error.providerErrorType,
    ...(input.error.providerErrorCode === undefined
      ? {}
      : {
          providerErrorCode: input.error.providerErrorCode,
        }),
    durationMs: 0,
    ...(input.error.code === MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE
      ? {
          validationFailureField: input.error.message.includes(
            "output token budget",
          )
            ? ("max_output_tokens" as const)
            : ("text" as const),
        }
      : {}),
  };
}

export function connectivityProbeDiagnosticsSummary(
  diagnostics: ModelConnectivityProbeFailureDiagnostics,
  modelErrorCode?: string,
): string {
  if (diagnostics.validationFailureField === "max_output_tokens") {
    return "Provider responded but produced no text within the connectivity probe output budget.";
  }
  if (diagnostics.failureStage === "response_normalization") {
    return "Provider returned HTTP success but OSVA could not normalize usable inference output.";
  }
  const kind = classifyProviderOperatorFailure({
    ...(diagnostics.provider !== undefined
      ? { provider: diagnostics.provider as ModelProvider }
      : {}),
    httpStatus: diagnostics.providerHttpStatus,
    providerErrorType: diagnostics.providerErrorType,
    providerErrorCode: diagnostics.providerErrorCode,
    modelErrorCode,
  });
  return presentModelProviderOperatorFailure(kind, "connectivity").explanation;
}
