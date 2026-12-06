import type {
  ModelProfileVersionId,
  ModelProviderConnectionVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import type {
  ModelConnectivityVerificationDiagnostics,
  ModelConnectivityVerificationFailureStage,
  ModelProfileVersionVerificationRecord,
  ModelProviderConnectionVersionVerificationRecord,
} from "@osva/domain";

import type {
  modelProfileVersionVerifications,
  modelProviderConnectionVersionVerifications,
} from "../schema/model-connectivity-verifications.js";

type ProfileRow = typeof modelProfileVersionVerifications.$inferSelect;
type ConnectionRow =
  typeof modelProviderConnectionVersionVerifications.$inferSelect;

function readOptionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

function readOptionalNumber(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function readOptionalStringArray(
  record: Record<string, unknown>,
  key: string,
): readonly string[] | undefined {
  const value = record[key];
  if (Array.isArray(value)) {
    const entries = value.filter(
      (item): item is string => typeof item === "string" && item.length > 0,
    );
    return entries.length > 0 ? entries : undefined;
  }
  if (typeof value === "string" && value.length > 0) {
    const entries = value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    return entries.length > 0 ? entries : undefined;
  }
  return undefined;
}

function isConnectivityVerificationFailureStage(
  value: string,
): value is ModelConnectivityVerificationFailureStage {
  return (
    value === "provider_request" ||
    value === "response_normalization" ||
    value === "output_validation"
  );
}

function parseDiagnostics(
  value: unknown,
): ModelConnectivityVerificationDiagnostics | undefined {
  if (value === null || value === undefined || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const diagnostics: ModelConnectivityVerificationDiagnostics = {
    ...(readOptionalString(record, "summary") === undefined
      ? {}
      : { summary: readOptionalString(record, "summary") }),
    ...(readOptionalString(record, "providerCode") === undefined
      ? {}
      : { providerCode: readOptionalString(record, "providerCode") }),
    ...(() => {
      const failureStage = readOptionalString(record, "failureStage");
      if (
        failureStage === undefined ||
        !isConnectivityVerificationFailureStage(failureStage)
      ) {
        return {};
      }
      return { failureStage };
    })(),
    ...(readOptionalString(record, "provider") === undefined
      ? {}
      : { provider: readOptionalString(record, "provider") }),
    ...(readOptionalString(record, "model") === undefined
      ? {}
      : { model: readOptionalString(record, "model") }),
    ...(readOptionalString(record, "providerRequestId") === undefined
      ? {}
      : { providerRequestId: readOptionalString(record, "providerRequestId") }),
    ...(readOptionalNumber(record, "providerHttpStatus") === undefined
      ? {}
      : {
          providerHttpStatus: readOptionalNumber(record, "providerHttpStatus"),
        }),
    ...(readOptionalString(record, "providerErrorType") === undefined
      ? {}
      : { providerErrorType: readOptionalString(record, "providerErrorType") }),
    ...(readOptionalString(record, "providerErrorCode") === undefined
      ? {}
      : { providerErrorCode: readOptionalString(record, "providerErrorCode") }),
    ...(readOptionalStringArray(record, "contentBlockTypes") === undefined
      ? {}
      : {
          contentBlockTypes: readOptionalStringArray(
            record,
            "contentBlockTypes",
          ),
        }),
    ...(readOptionalString(record, "stopReason") === undefined
      ? {}
      : { stopReason: readOptionalString(record, "stopReason") }),
    ...(readOptionalNumber(record, "inputTokens") === undefined
      ? {}
      : { inputTokens: readOptionalNumber(record, "inputTokens") }),
    ...(readOptionalNumber(record, "outputTokens") === undefined
      ? {}
      : { outputTokens: readOptionalNumber(record, "outputTokens") }),
    ...(readOptionalString(record, "validationFailureField") === undefined
      ? {}
      : {
          validationFailureField: readOptionalString(
            record,
            "validationFailureField",
          ),
        }),
    ...(readOptionalNumber(record, "durationMs") === undefined
      ? {}
      : { durationMs: readOptionalNumber(record, "durationMs") }),
    ...(readOptionalNumber(record, "attemptedMaxOutputTokens") === undefined
      ? {}
      : {
          attemptedMaxOutputTokens: readOptionalNumber(
            record,
            "attemptedMaxOutputTokens",
          ),
        }),
    ...(readOptionalNumber(record, "retryAttemptedMaxOutputTokens") ===
    undefined
      ? {}
      : {
          retryAttemptedMaxOutputTokens: readOptionalNumber(
            record,
            "retryAttemptedMaxOutputTokens",
          ),
        }),
  };
  return Object.keys(diagnostics).length > 0 ? diagnostics : undefined;
}

export function modelProfileVersionVerificationFromRow(
  row: ProfileRow,
): ModelProfileVersionVerificationRecord {
  return {
    modelProfileVersionId: row.modelProfileVersionId as ModelProfileVersionId,
    workspaceId: row.workspaceId as WorkspaceId,
    outcome: row.outcome as ModelProfileVersionVerificationRecord["outcome"],
    checkedAt: row.checkedAt,
    lastSuccessAt: row.lastSuccessAt ?? undefined,
    failureCode: row.failureCode ?? undefined,
    diagnostics: parseDiagnostics(row.diagnosticsJson),
    bindingConnectionVersionId:
      row.bindingConnectionVersionId as ModelProviderConnectionVersionId,
    bindingCredentialVersionId: row.bindingCredentialVersionId ?? undefined,
    attemptId: row.attemptId,
  };
}

export function modelProviderConnectionVersionVerificationFromRow(
  row: ConnectionRow,
): ModelProviderConnectionVersionVerificationRecord {
  return {
    connectionVersionId:
      row.connectionVersionId as ModelProviderConnectionVersionId,
    workspaceId: row.workspaceId as WorkspaceId,
    kind: row.kind as ModelProviderConnectionVersionVerificationRecord["kind"],
    outcome:
      row.outcome as ModelProviderConnectionVersionVerificationRecord["outcome"],
    checkedAt: row.checkedAt,
    lastSuccessAt: row.lastSuccessAt ?? undefined,
    failureCode: row.failureCode ?? undefined,
    diagnostics: parseDiagnostics(row.diagnosticsJson),
    bindingCredentialVersionId: row.bindingCredentialVersionId ?? undefined,
    testedModel: row.testedModel ?? undefined,
    attemptId: row.attemptId,
  };
}

export type ModelConnectivityVerificationDiagnosticsJsonValue =
  string | number | readonly string[];

export function diagnosticsToJson(
  diagnostics: ModelConnectivityVerificationDiagnostics | undefined,
): Record<string, ModelConnectivityVerificationDiagnosticsJsonValue> | null {
  if (diagnostics === undefined) {
    return null;
  }
  const next: Record<
    string,
    ModelConnectivityVerificationDiagnosticsJsonValue
  > = {};
  const stringFields = [
    "summary",
    "providerCode",
    "failureStage",
    "provider",
    "model",
    "providerRequestId",
    "providerErrorType",
    "providerErrorCode",
    "stopReason",
    "validationFailureField",
  ] as const;
  for (const key of stringFields) {
    const value = diagnostics[key];
    if (value !== undefined) {
      next[key] = value;
    }
  }
  if (
    diagnostics.contentBlockTypes !== undefined &&
    diagnostics.contentBlockTypes.length > 0
  ) {
    next.contentBlockTypes = diagnostics.contentBlockTypes;
  }
  const numberFields = [
    "providerHttpStatus",
    "inputTokens",
    "outputTokens",
    "attemptedMaxOutputTokens",
    "retryAttemptedMaxOutputTokens",
    "durationMs",
  ] as const;
  for (const key of numberFields) {
    const value = diagnostics[key];
    if (value !== undefined) {
      next[key] = value;
    }
  }
  return Object.keys(next).length > 0 ? next : null;
}
