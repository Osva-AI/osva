import type { ModelProvider } from "./model-gateway.js";
import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  WorkspaceId,
} from "./ids.js";

export const MANAGED_CREDENTIAL_PURPOSES = {
  PROVIDER_API_KEY: "PROVIDER_API_KEY",
} as const;

export type ManagedCredentialPurpose =
  (typeof MANAGED_CREDENTIAL_PURPOSES)[keyof typeof MANAGED_CREDENTIAL_PURPOSES];

export const MANAGED_CREDENTIAL_STATUSES = {
  ACTIVE: "ACTIVE",
  DISABLED: "DISABLED",
  REVOKED: "REVOKED",
} as const;

export const MANAGED_CREDENTIAL_VERSION_STATUSES = {
  ACTIVE: "ACTIVE",
  REVOKED: "REVOKED",
} as const;

export type ManagedCredentialVersionStatus =
  (typeof MANAGED_CREDENTIAL_VERSION_STATUSES)[keyof typeof MANAGED_CREDENTIAL_VERSION_STATUSES];

export type ManagedCredentialStatus =
  (typeof MANAGED_CREDENTIAL_STATUSES)[keyof typeof MANAGED_CREDENTIAL_STATUSES];

export const MANAGED_CREDENTIAL_NAME_MAX_LENGTH = 128;
export const MANAGED_CREDENTIAL_SECRET_MAX_LENGTH = 8_192;
export const MANAGED_CREDENTIAL_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** Authenticated encryption format stored with each credential version. */
export const CREDENTIAL_ENCRYPTION_FORMAT_VERSION = 1 as const;

export const PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES = {
  MODEL_PROVIDER_EXECUTION: "MODEL_PROVIDER_EXECUTION",
  MODEL_PROVIDER_CONNECTIVITY_TEST: "MODEL_PROVIDER_CONNECTIVITY_TEST",
  MODEL_PROVIDER_DISCOVERY: "MODEL_PROVIDER_DISCOVERY",
} as const;

export type ProviderCredentialResolutionPurpose =
  (typeof PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES)[keyof typeof PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES];

/** Public metadata. Never includes ciphertext, plaintext, or key material. */
export interface ManagedCredentialMetadataV1 {
  readonly id: ManagedCredentialId;
  readonly workspaceId: WorkspaceId;
  readonly name: string;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly status: ManagedCredentialStatus;
  readonly allowsCustomEndpoints: boolean;
  readonly currentVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly disabledAt?: string;
  readonly revokedAt?: string;
}

export interface ManagedCredentialVersionMetadataV1 {
  readonly id: ManagedCredentialVersionId;
  readonly credentialId: ManagedCredentialId;
  readonly version: number;
  readonly status: ManagedCredentialVersionStatus;
  readonly approvedCustomEndpoint?: string;
  readonly encryptionFormatVersion: number;
  readonly keyId: string;
  readonly createdAt: string;
  readonly revokedAt?: string;
}

export interface ManagedCredentialResourceV1 {
  readonly credential: ManagedCredentialMetadataV1;
  readonly versions: readonly ManagedCredentialVersionMetadataV1[];
}

export interface ManagedCredentialListResourceV1 {
  readonly credentials: readonly ManagedCredentialMetadataV1[];
}
