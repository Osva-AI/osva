import type { ModelStreamEvent, ModelToolCall } from "@osva-ai/contracts";
import {
  INFERENCE_MODEL_INVOCATION_SOURCES,
  MODEL_ERROR_CODES,
  isCanonicalJsonValue,
} from "@osva-ai/contracts";
import type { ModelStreamEventSource } from "@osva-ai/contracts";
import {
  ModelGatewayError,
  ModelStreamSession,
  buildProviderInvocationMetadata,
  sanitizeProviderModelId,
  sanitizeProviderRequestId,
  toModelStreamUsage,
  type ModelFinishReason,
  type ModelProviderAdapter,
  type ProviderGenerateTextResult,
  type ResolvedProviderGenerateTextRequest,
} from "@osva/model-gateway";
import Anthropic from "@anthropic-ai/sdk";
import type { Message } from "@anthropic-ai/sdk/resources/messages/messages";

import { normalizeAnthropicMessagesUsage } from "./anthropic-usage.js";
import { buildAnthropicMessagesCreateBody } from "./anthropic-messages-create-body.js";
import { anthropicErrorMetadata } from "./anthropic-provider-error-metadata.js";
import { emitAnthropicOperatorHttpDiagnostic } from "./anthropic-operator-http-diagnostic.js";
import { isAnthropicProviderErrorDiagnosticsEnabled } from "./anthropic-provider-error-fingerprint.js";

export const ANTHROPIC_PROVIDER = "anthropic" as const;

/**
 * Official Anthropic Node SDK default maxRetries is 2. OSVA disables SDK
 * retries so one generateText call is one observable provider attempt.
 */
export const ANTHROPIC_SDK_MAX_RETRIES = 0;

/** Structured outputs (`output_config`) require a current Messages API version. */
export const ANTHROPIC_MESSAGES_API_VERSION = "2026-10-21" as const;

export interface AnthropicProviderAdapterOptions {
  readonly apiKey: string;
  readonly baseURL?: string;
  readonly fetch?: typeof fetch;
  readonly maxRetries?: number;
  readonly timeout?: number;
  /** Anthropic Console workspace id for multi-workspace / identity-linked keys. */
  readonly anthropicWorkspaceId?: string;
}

export class AnthropicProviderAdapter implements ModelProviderAdapter {
  private readonly client: Anthropic;

  constructor(options: AnthropicProviderAdapterOptions) {
    const workspaceId = options.anthropicWorkspaceId?.trim();
    const defaultHeaders: Record<string, string> = {
      "anthropic-version": ANTHROPIC_MESSAGES_API_VERSION,
    };
    if (workspaceId !== undefined && workspaceId.length > 0) {
      defaultHeaders["anthropic-workspace-id"] = workspaceId;
    }

    this.client = new Anthropic({
      apiKey: options.apiKey,
      baseURL: options.baseURL,
      fetch: options.fetch,
      maxRetries: options.maxRetries ?? ANTHROPIC_SDK_MAX_RETRIES,
      timeout: options.timeout,
      defaultHeaders,
    });
  }

  generateCompletionStream(
    request: ResolvedProviderGenerateTextRequest,
  ): ModelStreamEventSource {
    return {
      [Symbol.asyncIterator]: () =>
        iterateAnthropicCompletionStream(this.client, request),
    };
  }

  async generateText(
    request: ResolvedProviderGenerateTextRequest,
  ): Promise<ProviderGenerateTextResult> {
    const params = buildAnthropicMessagesCreateBody(request);

    try {
      const response = await this.client.messages.create(params, {
        signal: request.signal,
      });
      return normalizeAnthropicResponse(request, response);
    } catch (error) {
      throw mapAnthropicError(error);
    }
  }
}

function normalizeAnthropicResponse(
  request: ResolvedProviderGenerateTextRequest,
  message: Message,
): ProviderGenerateTextResult {
  const toolCalls = normalizeToolCalls(message.content);
  const text = normalizeOptionalOutputText(message.content);
  const finish = normalizeAnthropicFinishReason(message.stop_reason);

  if (
    toolCalls.length === 0 &&
    (text === undefined || text.length === 0) &&
    finish.reason !== "blocked"
  ) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
      finish.reason === "length"
        ? "The model provider exhausted the output token budget before returning text."
        : "The model provider returned no usable output.",
      { provider: ANTHROPIC_PROVIDER, retryable: false },
    );
  }

  const reportedModel = sanitizeProviderModelId(message.model);

  return {
    text,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    usage: normalizeAnthropicMessagesUsage(message.usage),
    finishReason: finish.reason,
    providerFinishReason: finish.raw,
    providerRequestId: sanitizeProviderRequestId(message.id),
    invocation: buildProviderInvocationMetadata(request.model, reportedModel),
  };
}

function normalizeOptionalOutputText(
  content: Message["content"],
): string | undefined {
  const text = content
    .filter((block) => block.type === "text")
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("")
    .trim();

  return text.length > 0 ? text : undefined;
}

function normalizeToolCalls(
  content: Message["content"],
): readonly ModelToolCall[] {
  const calls: ModelToolCall[] = [];

  for (const block of content) {
    if (block.type !== "tool_use") {
      continue;
    }

    if (!isCanonicalJsonValue(block.input)) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider returned invalid tool arguments.",
        { provider: ANTHROPIC_PROVIDER, retryable: false },
      );
    }

    calls.push({
      id: block.id,
      name: block.name,
      arguments: block.input,
    });
  }

  return calls;
}

function normalizeAnthropicFinishReason(
  stopReason: Message["stop_reason"] | null,
): { readonly reason: ModelFinishReason; readonly raw: string | undefined } {
  const raw = stopReason ?? undefined;

  switch (stopReason) {
    case "end_turn":
    case "stop_sequence":
      return { reason: "stop", raw };
    case "max_tokens":
      return { reason: "length", raw };
    case "refusal":
      return { reason: "blocked", raw };
    case "tool_use":
      return { reason: "tool_call", raw };
    case "pause_turn":
      return { reason: "other", raw };
    default:
      if (String(raw) === "model_context_window_exceeded") {
        return { reason: "length", raw };
      }
      return { reason: "other", raw };
  }
}

export function mapAnthropicError(error: unknown): ModelGatewayError {
  if (error instanceof ModelGatewayError) {
    return error;
  }

  if (error instanceof Anthropic.AuthenticationError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      "The model provider rejected the request credentials.",
      {
        ...anthropicErrorMetadata(error),
        retryable: false,
      },
    );
  }

  if (error instanceof Anthropic.PermissionDeniedError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      "The model provider denied permission for the request.",
      {
        ...anthropicErrorMetadata(error),
        retryable: false,
      },
    );
  }

  if (error instanceof Anthropic.RateLimitError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_RATE_LIMITED,
      "The model provider rate-limited the request.",
      {
        ...anthropicErrorMetadata(error),
        retryable: true,
        retryAfterMs: parseRetryAfterMs(error.headers),
      },
    );
  }

  if (error instanceof Anthropic.NotFoundError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_NOT_FOUND,
      "The configured model was not found at the provider.",
      {
        ...anthropicErrorMetadata(error),
        retryable: false,
      },
    );
  }

  if (error instanceof Anthropic.BadRequestError) {
    const metadata = anthropicErrorMetadata(error);
    if (isAnthropicProviderErrorDiagnosticsEnabled()) {
      emitAnthropicOperatorHttpDiagnostic(
        (line) => process.stderr.write(line),
        metadata,
      );
    }
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_INVALID_REQUEST,
      "The model provider rejected the request.",
      {
        ...metadata,
        retryable: false,
      },
    );
  }

  if (error instanceof Anthropic.APIUserAbortError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_CANCELLED,
      "The model provider request was cancelled.",
      { provider: ANTHROPIC_PROVIDER, retryable: false },
    );
  }

  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_REQUEST_TIMEOUT,
      "The model provider request timed out.",
      { provider: ANTHROPIC_PROVIDER, retryable: true },
    );
  }

  if (error instanceof Anthropic.InternalServerError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
      "The model provider is temporarily unavailable.",
      {
        ...anthropicErrorMetadata(error),
        retryable: true,
      },
    );
  }

  if (error instanceof Anthropic.APIConnectionError) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
      "The model provider request failed.",
      { provider: ANTHROPIC_PROVIDER, retryable: true },
    );
  }

  if (error instanceof Anthropic.APIError) {
    if (error.status === 529) {
      return new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
        "The model provider is overloaded.",
        {
          ...anthropicErrorMetadata(error),
          retryable: true,
        },
      );
    }

    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
      "The model provider returned an error.",
      {
        ...anthropicErrorMetadata(error),
        retryable: error.status >= 500,
      },
    );
  }

  return new ModelGatewayError(
    MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
    "The model provider request failed.",
    { provider: ANTHROPIC_PROVIDER, retryable: false },
  );
}

function parseRetryAfterMs(headers: Headers | undefined): number | undefined {
  const value = headers?.get("retry-after");
  if (value === null || value === undefined || value.trim().length === 0) {
    return undefined;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const date = Date.parse(value);
  if (Number.isFinite(date)) {
    return Math.max(0, date - Date.now());
  }

  return undefined;
}

async function* iterateAnthropicCompletionStream(
  client: Anthropic,
  request: ResolvedProviderGenerateTextRequest,
): AsyncGenerator<ModelStreamEvent> {
  const session = new ModelStreamSession();
  const params = buildAnthropicMessagesCreateBody(request);
  let yielded = false;
  let providerRequestId: string | undefined;
  let finishReason: ModelFinishReason = "other";

  try {
    const stream = client.messages.stream(params, { signal: request.signal });
    for await (const event of stream) {
      yielded = true;
      switch (event.type) {
        case "message_start":
          providerRequestId = sanitizeProviderRequestId(event.message.id);
          break;
        case "content_block_start":
          if (event.content_block.type === "tool_use") {
            yield session.toolCallStart(
              event.index,
              event.content_block.id,
              event.content_block.name,
            );
          }
          break;
        case "content_block_delta":
          if (
            event.delta.type === "text_delta" &&
            event.delta.text.length > 0
          ) {
            yield session.textDelta(event.delta.text);
          }
          if (event.delta.type === "input_json_delta") {
            yield session.toolCallArgumentsDelta(
              event.index,
              event.delta.partial_json,
            );
          }
          break;
        case "message_delta": {
          const normalizedUsage = normalizeAnthropicMessagesUsage(
            event.usage as Message["usage"],
          );
          if (
            normalizedUsage !== undefined &&
            normalizedUsage.incomplete !== true
          ) {
            yield session.usageFinal(
              toModelStreamUsage(normalizedUsage),
              INFERENCE_MODEL_INVOCATION_SOURCES[0],
              providerRequestId,
            );
          }
          if (event.delta.stop_reason !== undefined) {
            finishReason = normalizeAnthropicFinishReason(
              event.delta.stop_reason,
            ).reason;
          }
          break;
        }
        case "message_stop":
          yield session.completed(finishReason, providerRequestId);
          return;
        default:
          break;
      }
    }
    yield session.failed(
      new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider stream ended without a terminal response.",
        { retryable: false, provider: ANTHROPIC_PROVIDER },
      ),
    );
  } catch (error) {
    if (!yielded) {
      throw mapAnthropicError(error);
    }
    yield session.failed(
      error instanceof ModelGatewayError ? error : mapAnthropicError(error),
    );
  }
}
