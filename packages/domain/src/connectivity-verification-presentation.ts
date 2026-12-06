import type {
  ModelConnectivityVerificationDiagnostics,
  ModelConnectivityVerificationOutcome,
  ModelProfileVersionVerificationRecord,
} from "./model-connectivity-verification.js";
import type { ManagedCredential } from "./managed-credential.js";
import type { ManagedCredentialVersion } from "./managed-credential-version.js";

export const STALE_CONNECTIVITY_TEST_MS = 10 * 60 * 1000;

/** Public API diagnostics: summary and provider code only (strict HTTP contract). */
export function toPublicModelConnectivityVerificationDiagnostics(
  diagnostics: ModelConnectivityVerificationDiagnostics | undefined,
): { readonly summary?: string; readonly providerCode?: string } | undefined {
  if (diagnostics === undefined) {
    return undefined;
  }
  const summary = diagnostics.summary?.trim();
  const providerCode = diagnostics.providerCode?.trim();
  if (
    (summary === undefined || summary.length === 0) &&
    (providerCode === undefined || providerCode.length === 0)
  ) {
    return undefined;
  }
  return {
    ...(summary !== undefined && summary.length > 0 ? { summary } : {}),
    ...(providerCode !== undefined && providerCode.length > 0
      ? { providerCode }
      : {}),
  };
}

export function normalizeConnectivityVerificationOutcome(input: {
  readonly outcome: ModelConnectivityVerificationOutcome;
  readonly checkedAt: Date;
  readonly now: Date;
}): ModelConnectivityVerificationOutcome {
  if (input.outcome !== "TESTING") {
    return input.outcome;
  }
  if (
    input.now.getTime() - input.checkedAt.getTime() <=
    STALE_CONNECTIVITY_TEST_MS
  ) {
    return "TESTING";
  }
  return "FAILED";
}

export function staleConnectivityFailureCode(
  outcome: ModelConnectivityVerificationOutcome,
  checkedAt: Date,
  now: Date,
): string | undefined {
  if (outcome !== "TESTING") {
    return undefined;
  }
  if (now.getTime() - checkedAt.getTime() <= STALE_CONNECTIVITY_TEST_MS) {
    return undefined;
  }
  return "STALE_TEST";
}

export type ManagedCredentialBindingUsability =
  | { readonly usable: true }
  | {
      readonly usable: false;
      readonly reason:
        | "CREDENTIAL_REVOKED"
        | "CREDENTIAL_DISABLED"
        | "CREDENTIAL_VERSION_REVOKED"
        | "CREDENTIAL_MISSING";
    };

export function resolveManagedCredentialBindingUsability(input: {
  readonly credential: ManagedCredential | null;
  readonly version: ManagedCredentialVersion | null;
}): ManagedCredentialBindingUsability {
  if (input.credential === null || input.version === null) {
    return { usable: false, reason: "CREDENTIAL_MISSING" };
  }
  if (input.credential.status === "REVOKED") {
    return { usable: false, reason: "CREDENTIAL_REVOKED" };
  }
  if (input.credential.status === "DISABLED") {
    return { usable: false, reason: "CREDENTIAL_DISABLED" };
  }
  if (input.version.status === "REVOKED") {
    return { usable: false, reason: "CREDENTIAL_VERSION_REVOKED" };
  }
  return { usable: true };
}

export function credentialBlocksReadiness(
  usability: ManagedCredentialBindingUsability,
): boolean {
  return !usability.usable;
}

export function applyNormalizedVerification<
  T extends Pick<
    ModelProfileVersionVerificationRecord,
    "outcome" | "checkedAt" | "failureCode"
  >,
>(record: T, now: Date): T {
  const normalized = normalizeConnectivityVerificationOutcome({
    outcome: record.outcome,
    checkedAt: record.checkedAt,
    now,
  });
  if (normalized === record.outcome) {
    return record;
  }
  return {
    ...record,
    outcome: normalized,
    failureCode:
      record.failureCode ??
      staleConnectivityFailureCode(record.outcome, record.checkedAt, now),
  };
}
