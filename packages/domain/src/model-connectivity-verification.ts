import type {
  ModelProfileVersionId,
  ModelProviderConnectionTestResult,
  ModelProviderConnectionVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";

export const MODEL_CONNECTIVITY_VERIFICATION_OUTCOMES = [
  "TESTING",
  "READY",
  "FAILED",
] as const;

export type ModelConnectivityVerificationOutcome =
  (typeof MODEL_CONNECTIVITY_VERIFICATION_OUTCOMES)[number];

export const MODEL_CONNECTIVITY_VERIFICATION_FAILURE_STAGES = [
  "provider_request",
  "response_normalization",
  "output_validation",
] as const;

export type ModelConnectivityVerificationFailureStage =
  (typeof MODEL_CONNECTIVITY_VERIFICATION_FAILURE_STAGES)[number];

export interface ModelProviderConnectionTestExecutionResult extends ModelProviderConnectionTestResult {
  readonly verificationDiagnostics?: ModelConnectivityVerificationDiagnostics;
}

export function toModelProviderConnectionTestResult(
  result: ModelProviderConnectionTestExecutionResult,
): ModelProviderConnectionTestResult {
  return {
    status: result.status,
    checkedAt: result.checkedAt,
    ...(result.code === undefined ? {} : { code: result.code }),
  };
}

export interface ModelConnectivityVerificationDiagnostics {
  readonly summary?: string;
  readonly providerCode?: string;
  readonly failureStage?: ModelConnectivityVerificationFailureStage;
  readonly provider?: string;
  readonly model?: string;
  readonly providerRequestId?: string;
  readonly providerHttpStatus?: number;
  readonly providerErrorType?: string;
  readonly providerErrorCode?: string;
  readonly contentBlockTypes?: readonly string[];
  readonly stopReason?: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly validationFailureField?: string;
  readonly attemptedMaxOutputTokens?: number;
  readonly retryAttemptedMaxOutputTokens?: number;
  readonly durationMs?: number;
}

/** Connectivity probe failure payload before presentation fields are attached. */
export type ModelConnectivityProbeFailureDiagnostics = Omit<
  ModelConnectivityVerificationDiagnostics,
  "summary" | "providerCode"
> & {
  readonly failureStage: ModelConnectivityVerificationFailureStage;
  readonly durationMs: number;
};

export function connectivityProbeFailureToVerificationDiagnostics(
  diagnostics: ModelConnectivityProbeFailureDiagnostics,
  presentation: {
    readonly providerCode: string;
    readonly summary: string;
  },
): ModelConnectivityVerificationDiagnostics {
  return {
    ...diagnostics,
    providerCode: presentation.providerCode,
    summary: presentation.summary,
  };
}

export interface ModelProfileVersionVerificationRecord {
  readonly modelProfileVersionId: ModelProfileVersionId;
  readonly workspaceId: WorkspaceId;
  readonly outcome: ModelConnectivityVerificationOutcome;
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics: ModelConnectivityVerificationDiagnostics | undefined;
  readonly bindingConnectionVersionId: ModelProviderConnectionVersionId;
  readonly bindingCredentialVersionId: string | undefined;
  readonly attemptId: string;
}

export type ModelProviderConnectionVerificationKind = "ACCOUNT" | "INFERENCE";

export interface ModelProviderConnectionVersionVerificationRecord {
  readonly connectionVersionId: ModelProviderConnectionVersionId;
  readonly workspaceId: WorkspaceId;
  readonly kind: ModelProviderConnectionVerificationKind;
  readonly outcome: ModelConnectivityVerificationOutcome;
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics: ModelConnectivityVerificationDiagnostics | undefined;
  readonly bindingCredentialVersionId: string | undefined;
  readonly testedModel: string | undefined;
  readonly attemptId: string;
}

export interface ModelConnectivityVerificationBinding {
  readonly connectionVersionId: ModelProviderConnectionVersionId;
  readonly credentialVersionId: string | undefined;
}

export function verificationBindingMatches(
  record: Pick<
    ModelProfileVersionVerificationRecord,
    "bindingConnectionVersionId" | "bindingCredentialVersionId"
  >,
  binding: ModelConnectivityVerificationBinding,
): boolean {
  if (record.bindingConnectionVersionId !== binding.connectionVersionId) {
    return false;
  }
  const recordCredential = record.bindingCredentialVersionId ?? "";
  const bindingCredential = binding.credentialVersionId ?? "";
  return recordCredential === bindingCredential;
}
