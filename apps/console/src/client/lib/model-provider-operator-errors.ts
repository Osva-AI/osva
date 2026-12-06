import {
  classifyProviderOperatorFailure,
  presentModelProviderOperatorFailure,
  type ModelProviderOperatorFailureKind,
} from "@osva/domain/model-provider-operator-failure";

import { ConsoleApiError } from "./console-api.js";
import type {
  OperatorGuidance,
  OperatorGuidanceAction,
} from "./operator-diagnostics";

function actionsForKind(
  kind: ModelProviderOperatorFailureKind,
): readonly OperatorGuidanceAction[] | undefined {
  switch (kind) {
    case "api_key_expired":
    case "api_key_invalid":
    case "credential_rejected":
    case "insufficient_permissions":
      return [{ id: "update_api_key", label: "Update API key" }];
    case "model_not_found":
    case "model_unavailable":
      return [{ id: "change_model", label: "Change model" }];
    case "catalog_unsupported":
      return [{ id: "change_model", label: "Enter model manually" }];
    case "quota_exhausted":
    case "rate_limited":
    case "service_unavailable":
    case "network_or_timeout":
    case "unknown":
      return [{ id: "retry", label: "Retry" }];
    default:
      return [{ id: "retry", label: "Retry" }];
  }
}

function guidanceFromKind(
  kind: ModelProviderOperatorFailureKind,
  context: "discovery" | "connectivity",
  nextSteps: readonly string[],
): OperatorGuidance {
  const presentation = presentModelProviderOperatorFailure(kind, context);
  const actions = actionsForKind(kind);
  const credentialKinds = new Set<ModelProviderOperatorFailureKind>([
    "api_key_expired",
    "api_key_invalid",
    "credential_rejected",
    "insufficient_permissions",
  ]);
  return {
    title: presentation.title,
    explanation: presentation.explanation,
    nextSteps,
    severity: credentialKinds.has(kind) ? "error" : "warning",
    recoverable: presentation.recoverable,
    ...(actions === undefined ? {} : { actions }),
  };
}

export function catalogDiscoveryGuidanceFromError(
  error: unknown,
): OperatorGuidance | undefined {
  if (error instanceof ConsoleApiError) {
    return describeProviderModelDiscoveryError({
      code: error.body.code,
      message: error.body.message,
    });
  }
  if (error !== undefined && error !== null) {
    return describeProviderModelDiscoveryError({});
  }
  return undefined;
}

export function describeProviderModelDiscoveryError(input: {
  readonly code?: string;
  readonly message?: string;
}): OperatorGuidance {
  const kind = discoveryApiCodeToKind(input.code);
  return guidanceFromKind(
    kind,
    "discovery",
    nextStepsForKind(kind, "discovery"),
  );
}

export function describeModelConnectivityFailure(input: {
  readonly code?: string;
}): OperatorGuidance {
  const kind = classifyProviderOperatorFailure({
    modelErrorCode: input.code,
  });
  return guidanceFromKind(
    kind,
    "connectivity",
    nextStepsForKind(kind, "connectivity"),
  );
}

function discoveryApiCodeToKind(
  code: string | undefined,
): ModelProviderOperatorFailureKind {
  switch (code) {
    case "provider_model_discovery_authentication_expired":
      return "api_key_expired";
    case "provider_model_discovery_authentication_invalid":
      return "api_key_invalid";
    case "provider_model_discovery_authentication_rejected":
      return "credential_rejected";
    case "provider_model_discovery_insufficient_permissions":
      return "insufficient_permissions";
    case "provider_model_discovery_quota":
      return "quota_exhausted";
    case "provider_model_discovery_rate_limited":
      return "rate_limited";
    case "provider_model_discovery_timeout":
      return "network_or_timeout";
    case "provider_model_discovery_catalog_unsupported":
      return "catalog_unsupported";
    case "provider_model_discovery_unavailable":
      return "service_unavailable";
    default:
      return "unknown";
  }
}

function nextStepsForKind(
  kind: ModelProviderOperatorFailureKind,
  context: "discovery" | "connectivity",
): readonly string[] {
  if (kind === "catalog_unsupported") {
    return [
      "Enter the exact model identifier manually and run a connectivity test.",
    ];
  }
  if (
    kind === "api_key_expired" ||
    kind === "api_key_invalid" ||
    kind === "credential_rejected" ||
    kind === "insufficient_permissions"
  ) {
    return ["Update the API key on the provider connection, then retry."];
  }
  if (kind === "model_not_found" || kind === "model_unavailable") {
    return [
      context === "discovery"
        ? "Choose a model your account can access, or enter an identifier manually."
        : "Choose a different model identifier and test again.",
    ];
  }
  if (kind === "quota_exhausted") {
    return ["Check billing and quota in your provider account, then retry."];
  }
  if (kind === "rate_limited" || kind === "network_or_timeout") {
    return ["Wait briefly, then use Retry."];
  }
  if (kind === "service_unavailable") {
    return ["Retry when the provider service is healthy."];
  }
  return ["Review the connection configuration and try again."];
}
