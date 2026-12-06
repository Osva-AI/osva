import type { ModelProfileVersionResource } from "../hooks/use-models";
import type { ModelConfigurationStatus } from "./model-guided-setup";
import { resolveProfileConfigurationStatus } from "./model-guided-setup";

export type ModelOperationalStatus =
  | "archived"
  | "incomplete"
  | "not_verified"
  | "testing"
  | "ready"
  | "test_failed"
  | "unavailable";

export function describeModelOperationalStatus(
  status: ModelOperationalStatus,
): string {
  switch (status) {
    case "archived":
      return "Archived";
    case "incomplete":
      return "Incomplete";
    case "not_verified":
      return "Not verified";
    case "testing":
      return "Testing";
    case "ready":
      return "Ready";
    case "test_failed":
      return "Test failed";
    case "unavailable":
      return "Unavailable";
    default:
      return status;
  }
}

export function describeModelOperationalListAction(
  status: ModelOperationalStatus,
): string {
  switch (status) {
    case "incomplete":
      return "Complete setup";
    case "not_verified":
      return "Test model";
    case "test_failed":
      return "Retest";
    case "unavailable":
      return "Fix connection";
    case "ready":
      return "Manage";
    case "archived":
      return "Restore";
    case "testing":
      return "Testing…";
    default:
      return "Manage";
  }
}

export function resolveModelOperationalStatus(input: {
  readonly configurationStatus: ModelConfigurationStatus;
  readonly lifecycleStatus?: "ACTIVE" | "ARCHIVED";
  readonly latestVersion?: ModelProfileVersionResource;
  readonly connectionCredentialConfigured?: boolean;
  readonly isTesting?: boolean;
}): ModelOperationalStatus {
  if (input.lifecycleStatus === "ARCHIVED") {
    return "archived";
  }
  if (input.isTesting === true) {
    return "testing";
  }
  if (input.configurationStatus !== "configured") {
    return "incomplete";
  }
  if (input.connectionCredentialConfigured === false) {
    return "unavailable";
  }
  const verification = input.latestVersion?.verification;
  if (verification?.credentialUsable === false) {
    return "unavailable";
  }
  if (verification === undefined) {
    return "not_verified";
  }
  if (!verification.appliesToCurrentBinding) {
    return "not_verified";
  }
  if (verification.outcome === "TESTING") {
    return "testing";
  }
  if (verification.outcome === "FAILED") {
    return "test_failed";
  }
  if (verification.outcome === "READY") {
    return "ready";
  }
  return "not_verified";
}

export function resolveProfileOperationalStatusFromVersions(input: {
  readonly versions: readonly ModelProfileVersionResource[];
  readonly lifecycleStatus?: "ACTIVE" | "ARCHIVED";
  readonly connectionCredentialConfigured?: boolean;
  readonly isTesting?: boolean;
}): ModelOperationalStatus {
  const configurationStatus = resolveProfileConfigurationStatus(input.versions);
  const latest =
    input.versions.length === 0
      ? undefined
      : input.versions.reduce((best, current) =>
          current.version > best.version ? current : best,
        );
  return resolveModelOperationalStatus({
    configurationStatus,
    lifecycleStatus: input.lifecycleStatus,
    latestVersion: latest,
    connectionCredentialConfigured: input.connectionCredentialConfigured,
    isTesting: input.isTesting,
  });
}

export function formatLastVerifiedLabel(
  verification: ModelProfileVersionResource["verification"],
): string | undefined {
  if (verification === undefined || !verification.appliesToCurrentBinding) {
    return undefined;
  }
  const stamp = verification.lastSuccessAt ?? verification.checkedAt;
  if (stamp === undefined) {
    return undefined;
  }
  return `Last tested ${new Date(stamp).toLocaleString()}`;
}
