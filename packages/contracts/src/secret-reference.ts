/**
 * Reference to a secret stored outside normal OSVA records.
 * Concrete backends stay in adapters. `key` is never a secret value.
 *
 * Environment references name an operator-allowlisted process variable.
 * Managed references name an immutable workspace credential version.
 */
export const SECRET_REFERENCE_SOURCES = {
  ENVIRONMENT: "environment",
  MANAGED: "managed",
} as const;

export type SecretReferenceSource =
  (typeof SECRET_REFERENCE_SOURCES)[keyof typeof SECRET_REFERENCE_SOURCES];

/** Fixed key marker for managed references. Not an environment variable name. */
export const MANAGED_SECRET_REFERENCE_KEY = "managed";

export interface SecretReference {
  readonly key: string;
  readonly source?: SecretReferenceSource;
  readonly credentialId?: string;
  readonly credentialVersionId?: string;
}

export function isManagedSecretReference(
  reference: SecretReference,
): reference is SecretReference & {
  readonly source: "managed";
  readonly credentialId: string;
  readonly credentialVersionId: string;
} {
  return reference.source === SECRET_REFERENCE_SOURCES.MANAGED;
}

export function managedSecretReference(input: {
  readonly credentialId: string;
  readonly credentialVersionId: string;
}): SecretReference {
  return {
    key: MANAGED_SECRET_REFERENCE_KEY,
    source: SECRET_REFERENCE_SOURCES.MANAGED,
    credentialId: input.credentialId,
    credentialVersionId: input.credentialVersionId,
  };
}
