import type {
  ManagedCredentialId,
  ManagedCredentialPurpose,
  ManagedCredentialStatus,
  ManagedCredentialVersionId,
  ManagedCredentialVersionStatus,
  ModelProvider,
  WorkspaceId,
} from "@osva-ai/contracts";
import { ManagedCredential, ManagedCredentialVersion } from "@osva/domain";

import type {
  managedCredentialVersions,
  managedCredentials,
} from "../schema/managed-credentials.js";

type CredentialRow = typeof managedCredentials.$inferSelect;
type VersionRow = typeof managedCredentialVersions.$inferSelect;

export function managedCredentialToRow(credential: ManagedCredential) {
  return {
    id: credential.id,
    workspaceId: credential.workspaceId,
    name: credential.name,
    purpose: credential.purpose,
    provider: credential.provider,
    status: credential.status,
    allowsCustomEndpoints: credential.allowsCustomEndpoints,
    currentVersion: credential.currentVersion,
    idempotencyKey: credential.idempotencyKey ?? null,
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    disabledAt: credential.disabledAt ?? null,
    revokedAt: credential.revokedAt ?? null,
    createdBySubject: credential.createdBySubject ?? null,
  };
}

export function managedCredentialFromRow(
  row: CredentialRow,
): ManagedCredential {
  return ManagedCredential.create({
    id: row.id as ManagedCredentialId,
    workspaceId: row.workspaceId as WorkspaceId,
    name: row.name,
    purpose: row.purpose as ManagedCredentialPurpose,
    provider: row.provider as ModelProvider,
    status: row.status as ManagedCredentialStatus,
    allowsCustomEndpoints: row.allowsCustomEndpoints,
    currentVersion: row.currentVersion,
    idempotencyKey: row.idempotencyKey ?? undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    disabledAt: row.disabledAt ?? undefined,
    revokedAt: row.revokedAt ?? undefined,
    createdBySubject: row.createdBySubject ?? undefined,
  });
}

export function managedCredentialVersionToRow(
  version: ManagedCredentialVersion,
  idempotencyFingerprint?: Buffer,
) {
  return {
    id: version.id,
    credentialId: version.credentialId,
    workspaceId: version.workspaceId,
    version: version.version,
    status: version.status,
    approvedCustomEndpoint: version.approvedCustomEndpoint ?? null,
    purpose: version.purpose,
    provider: version.provider,
    encryptionFormatVersion: version.encryptionFormatVersion,
    keyId: version.keyId,
    ciphertext: version.ciphertext,
    nonce: version.nonce,
    authTag: version.authTag,
    idempotencyKey: version.idempotencyKey ?? null,
    idempotencyFingerprint: idempotencyFingerprint ?? null,
    createdAt: version.createdAt,
    revokedAt: version.revokedAt ?? null,
    createdBySubject: version.createdBySubject ?? null,
  };
}

export function managedCredentialVersionFromRow(
  row: VersionRow,
): ManagedCredentialVersion {
  return ManagedCredentialVersion.create({
    id: row.id as ManagedCredentialVersionId,
    credentialId: row.credentialId as ManagedCredentialId,
    workspaceId: row.workspaceId as WorkspaceId,
    version: row.version,
    status: row.status as ManagedCredentialVersionStatus,
    approvedCustomEndpoint: row.approvedCustomEndpoint ?? undefined,
    purpose: row.purpose as ManagedCredentialPurpose,
    provider: row.provider as ModelProvider,
    encryptionFormatVersion: row.encryptionFormatVersion,
    keyId: row.keyId,
    ciphertext: row.ciphertext,
    nonce: row.nonce,
    authTag: row.authTag,
    idempotencyKey: row.idempotencyKey ?? undefined,
    createdAt: row.createdAt,
    revokedAt: row.revokedAt ?? undefined,
    createdBySubject: row.createdBySubject ?? undefined,
  });
}
