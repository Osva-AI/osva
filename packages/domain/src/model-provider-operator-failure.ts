import type { ModelProvider } from "@osva-ai/contracts";
import { MODEL_ERROR_CODES, type ModelErrorCode } from "@osva-ai/contracts";

/** Sanitized operator-facing failure category (not a provider error body). */
export const MODEL_PROVIDER_OPERATOR_FAILURE_KINDS = [
  "api_key_expired",
  "api_key_invalid",
  "credential_rejected",
  "insufficient_permissions",
  "quota_exhausted",
  "rate_limited",
  "model_not_found",
  "model_unavailable",
  "service_unavailable",
  "network_or_timeout",
  "catalog_unsupported",
  "unknown",
] as const;

export type ModelProviderOperatorFailureKind =
  (typeof MODEL_PROVIDER_OPERATOR_FAILURE_KINDS)[number];

export interface ClassifyProviderOperatorFailureInput {
  readonly provider?: ModelProvider;
  readonly httpStatus?: number;
  readonly providerErrorType?: string;
  readonly providerErrorCode?: string;
  readonly modelErrorCode?: string;
}

const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,128}$/;

function sanitizeToken(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (trimmed === undefined || trimmed.length === 0) {
    return undefined;
  }
  return SAFE_TOKEN.test(trimmed) ? trimmed : undefined;
}

function normalizedTokens(input: ClassifyProviderOperatorFailureInput): {
  readonly type: string;
  readonly code: string;
} {
  const type = sanitizeToken(input.providerErrorType)?.toLowerCase() ?? "";
  const code = sanitizeToken(input.providerErrorCode)?.toLowerCase() ?? "";
  return { type, code };
}

/**
 * Classifies provider failures using documented error types/codes and OSVA model
 * error codes. HTTP status alone never implies key expiration.
 */
export function classifyProviderOperatorFailure(
  input: ClassifyProviderOperatorFailureInput,
): ModelProviderOperatorFailureKind {
  const modelCode = input.modelErrorCode?.trim();
  if (modelCode === MODEL_ERROR_CODES.MODEL_NOT_FOUND) {
    return "model_not_found";
  }
  if (modelCode === MODEL_ERROR_CODES.MODEL_RATE_LIMITED) {
    return "rate_limited";
  }
  if (modelCode === MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED) {
    return "quota_exhausted";
  }
  if (modelCode === MODEL_ERROR_CODES.MODEL_REQUEST_TIMEOUT) {
    return "network_or_timeout";
  }
  if (
    modelCode === MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE ||
    modelCode === MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR
  ) {
    return input.httpStatus !== undefined && input.httpStatus >= 500
      ? "service_unavailable"
      : "model_unavailable";
  }
  if (modelCode === MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE) {
    return "model_unavailable";
  }

  const { type, code } = normalizedTokens(input);

  if (
    code.includes("expired") ||
    code === "api_key_expired" ||
    type.includes("expired")
  ) {
    return "api_key_expired";
  }

  if (
    code === "invalid_api_key" ||
    code === "invalid_x-api-key" ||
    type === "authentication_error" ||
    code === "unauthorized"
  ) {
    return "api_key_invalid";
  }

  if (
    type === "permission_error" ||
    code === "insufficient_permissions" ||
    code === "insufficient_scope"
  ) {
    return "insufficient_permissions";
  }

  if (
    code === "insufficient_quota" ||
    type === "insufficient_quota" ||
    (input.httpStatus === 402 && code.length === 0)
  ) {
    return "quota_exhausted";
  }

  if (
    code === "rate_limit_exceeded" ||
    type === "rate_limit_error" ||
    input.httpStatus === 429
  ) {
    return "rate_limited";
  }

  if (code === "model_not_found" || type === "not_found_error") {
    return "model_not_found";
  }

  if (input.httpStatus !== undefined && input.httpStatus >= 500) {
    return "service_unavailable";
  }

  if (
    modelCode === MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR ||
    input.httpStatus === 401 ||
    input.httpStatus === 403
  ) {
    return code.length > 0 || type.length > 0
      ? "credential_rejected"
      : "credential_rejected";
  }

  return "unknown";
}

export function modelErrorCodeFromOperatorKind(
  kind: ModelProviderOperatorFailureKind,
): ModelErrorCode {
  switch (kind) {
    case "api_key_expired":
    case "api_key_invalid":
    case "credential_rejected":
    case "insufficient_permissions":
      return MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR;
    case "quota_exhausted":
      return MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED;
    case "rate_limited":
      return MODEL_ERROR_CODES.MODEL_RATE_LIMITED;
    case "model_not_found":
      return MODEL_ERROR_CODES.MODEL_NOT_FOUND;
    case "network_or_timeout":
      return MODEL_ERROR_CODES.MODEL_REQUEST_TIMEOUT;
    case "service_unavailable":
      return MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR;
    case "model_unavailable":
      return MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE;
    case "catalog_unsupported":
      return MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE;
    case "unknown":
    default:
      return MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR;
  }
}

export interface ModelProviderOperatorFailurePresentation {
  readonly title: string;
  readonly explanation: string;
  readonly recoverable: boolean;
}

export function presentModelProviderOperatorFailure(
  kind: ModelProviderOperatorFailureKind,
  context: "discovery" | "connectivity",
): ModelProviderOperatorFailurePresentation {
  switch (kind) {
    case "api_key_expired":
      return {
        title: "API key expired",
        explanation:
          "The provider reported that this API key has expired. OSVA does not store or display the key.",
        recoverable: true,
      };
    case "api_key_invalid":
      return {
        title: "Invalid API key",
        explanation:
          "The provider rejected the API key. It may be incorrect, revoked, or no longer active.",
        recoverable: true,
      };
    case "credential_rejected":
      return {
        title: "API key rejected",
        explanation:
          "The provider did not accept the credentials bound to this connection version.",
        recoverable: true,
      };
    case "insufficient_permissions":
      return {
        title: "Insufficient permissions",
        explanation:
          "The API key is valid but does not have permission for this provider operation.",
        recoverable: true,
      };
    case "quota_exhausted":
      return {
        title: "Quota or billing limit",
        explanation:
          "The provider account does not have enough quota or billing access for this request.",
        recoverable: true,
      };
    case "rate_limited":
      return {
        title: "Rate limited",
        explanation:
          "The provider asked OSVA to slow down. This is usually temporary.",
        recoverable: true,
      };
    case "model_not_found":
      return {
        title: "Model not found",
        explanation:
          context === "discovery"
            ? "The provider did not return model catalog access for this account."
            : "The provider does not recognize the configured model identifier for this connection.",
        recoverable: true,
      };
    case "model_unavailable":
      return {
        title: "Model unavailable",
        explanation:
          "The provider could not serve this model right now. The identifier may be wrong or temporarily unavailable.",
        recoverable: true,
      };
    case "service_unavailable":
      return {
        title: "Provider unavailable",
        explanation:
          "The provider returned a server error. OSVA did not receive a complete response.",
        recoverable: true,
      };
    case "network_or_timeout":
      return {
        title: "Connection timed out",
        explanation:
          "OSVA could not complete the provider request before the timeout.",
        recoverable: true,
      };
    case "catalog_unsupported":
      return {
        title: "Catalog not supported",
        explanation:
          "This endpoint does not expose a compatible model list. Enter the model identifier manually.",
        recoverable: true,
      };
    case "unknown":
    default:
      return {
        title:
          context === "discovery"
            ? "Could not load models"
            : "Connectivity test failed",
        explanation:
          "OSVA could not complete the provider request. Details from the provider are not shown.",
        recoverable: true,
      };
  }
}

export function parseSanitizedProviderErrorBody(body: unknown): {
  readonly providerErrorType?: string;
  readonly providerErrorCode?: string;
} {
  if (body === null || typeof body !== "object") {
    return {};
  }
  const record = body as Record<string, unknown>;
  const nested =
    record.error !== null && typeof record.error === "object"
      ? (record.error as Record<string, unknown>)
      : record;
  return {
    providerErrorType: sanitizeToken(
      readString(nested, "type") ?? readString(nested, "status"),
    ),
    providerErrorCode: sanitizeToken(
      readString(nested, "code") ?? readString(nested, "reason"),
    ),
  };
}

function readString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}
