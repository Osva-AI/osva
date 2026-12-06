import type { ModelProvider } from "@osva-ai/contracts";
import type { ModelConnectivityVerificationDiagnostics } from "@osva/domain";

import { logEvent } from "./log.js";
import { resolveRequestId } from "./security-request-context.js";

export function logModelProviderConnectivityTestFailure(input: {
  readonly provider: ModelProvider;
  readonly model: string;
  readonly connectionVersionId: string;
  readonly code: string | undefined;
  readonly diagnostics: ModelConnectivityVerificationDiagnostics | undefined;
}): void {
  const fields: Record<string, string | number> = {
    requestId: resolveRequestId(),
    provider: input.provider,
    model: input.model,
    connectionVersionId: input.connectionVersionId,
    failureStage: input.diagnostics?.failureStage ?? "provider_request",
  };
  if (input.code !== undefined) {
    fields.code = input.code;
  }
  if (input.diagnostics?.providerRequestId !== undefined) {
    fields.providerRequestId = input.diagnostics.providerRequestId;
  }
  if (input.diagnostics?.providerHttpStatus !== undefined) {
    fields.providerHttpStatus = input.diagnostics.providerHttpStatus;
  }
  if (input.diagnostics?.providerErrorType !== undefined) {
    fields.providerErrorType = input.diagnostics.providerErrorType;
  }
  if (input.diagnostics?.stopReason !== undefined) {
    fields.stopReason = input.diagnostics.stopReason;
  }
  if (
    input.diagnostics?.contentBlockTypes !== undefined &&
    input.diagnostics.contentBlockTypes.length > 0
  ) {
    fields.contentBlockTypes = input.diagnostics.contentBlockTypes.join(",");
  }
  if (input.diagnostics?.validationFailureField !== undefined) {
    fields.validationFailureField = input.diagnostics.validationFailureField;
  }
  if (input.diagnostics?.inputTokens !== undefined) {
    fields.inputTokens = input.diagnostics.inputTokens;
  }
  if (input.diagnostics?.outputTokens !== undefined) {
    fields.outputTokens = input.diagnostics.outputTokens;
  }
  if (input.diagnostics?.durationMs !== undefined) {
    fields.durationMs = input.diagnostics.durationMs;
  }
  if (input.diagnostics?.attemptedMaxOutputTokens !== undefined) {
    fields.attemptedMaxOutputTokens =
      input.diagnostics.attemptedMaxOutputTokens;
  }
  if (input.diagnostics?.retryAttemptedMaxOutputTokens !== undefined) {
    fields.retryAttemptedMaxOutputTokens =
      input.diagnostics.retryAttemptedMaxOutputTokens;
  }
  logEvent("model_provider_connectivity_test.failed", fields);
}
