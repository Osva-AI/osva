import type {
  ManagedCredentialMetadataV1,
  ManagedCredentialVersionMetadataV1,
} from "@osva-ai/contracts";

import type { ManagedCredential } from "./managed-credential.js";
import type { ManagedCredentialVersion } from "./managed-credential-version.js";

export function toManagedCredentialMetadata(
  credential: ManagedCredential,
): ManagedCredentialMetadataV1 {
  return {
    id: credential.id,
    workspaceId: credential.workspaceId,
    name: credential.name,
    purpose: credential.purpose,
    provider: credential.provider,
    status: credential.status,
    allowsCustomEndpoints: credential.allowsCustomEndpoints,
    currentVersion: credential.currentVersion,
    createdAt: credential.createdAt.toISOString(),
    updatedAt: credential.updatedAt.toISOString(),
    ...(credential.disabledAt === undefined
      ? {}
      : { disabledAt: credential.disabledAt.toISOString() }),
    ...(credential.revokedAt === undefined
      ? {}
      : { revokedAt: credential.revokedAt.toISOString() }),
  };
}

export function toManagedCredentialVersionMetadata(
  version: ManagedCredentialVersion,
): ManagedCredentialVersionMetadataV1 {
  return {
    id: version.id,
    credentialId: version.credentialId,
    version: version.version,
    status: version.status,
    ...(version.approvedCustomEndpoint === undefined
      ? {}
      : { approvedCustomEndpoint: version.approvedCustomEndpoint }),
    encryptionFormatVersion: version.encryptionFormatVersion,
    keyId: version.keyId,
    createdAt: version.createdAt.toISOString(),
    ...(version.revokedAt === undefined
      ? {}
      : { revokedAt: version.revokedAt.toISOString() }),
  };
}
