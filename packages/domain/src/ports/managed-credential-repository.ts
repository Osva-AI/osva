import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";

import type { ManagedCredential } from "../managed-credential.js";
import type { ManagedCredentialVersion } from "../managed-credential-version.js";
import type { SecurityAuditEvent } from "../security-audit-event.js";

export interface ManagedCredentialRecord {
  readonly credential: ManagedCredential;
  readonly version: ManagedCredentialVersion;
}

export interface InsertManagedCredentialInput {
  readonly credential: ManagedCredential;
  readonly version: ManagedCredentialVersion;
  readonly idempotencyFingerprint?: Buffer;
  readonly auditEvent: SecurityAuditEvent;
}

export type InsertManagedCredentialResult =
  | { readonly outcome: "created" }
  | { readonly outcome: "replay"; readonly record: ManagedCredentialRecord };

export interface AppendManagedCredentialVersionInput {
  readonly credential: ManagedCredential;
  readonly version: ManagedCredentialVersion;
  readonly idempotencyFingerprint?: Buffer;
  readonly auditEvent: SecurityAuditEvent;
}

export type AppendManagedCredentialVersionResult =
  | { readonly outcome: "created" }
  | { readonly outcome: "replay"; readonly record: ManagedCredentialRecord };

export interface SaveManagedCredentialLifecycleInput {
  readonly credential: ManagedCredential;
  readonly auditEvent: SecurityAuditEvent;
}

export interface SaveManagedCredentialVersionLifecycleInput {
  readonly version: ManagedCredentialVersion;
  readonly auditEvent: SecurityAuditEvent;
}

export interface ManagedCredentialRepository {
  insertCredential(
    input: InsertManagedCredentialInput,
  ): Promise<InsertManagedCredentialResult>;
  appendVersion(
    input: AppendManagedCredentialVersionInput,
  ): Promise<AppendManagedCredentialVersionResult>;
  saveLifecycle(input: SaveManagedCredentialLifecycleInput): Promise<void>;
  saveVersionLifecycle(
    input: SaveManagedCredentialVersionLifecycleInput,
  ): Promise<void>;
  findByWorkspaceAndId(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredential | null>;
  listByWorkspaceId(workspaceId: WorkspaceId): Promise<ManagedCredential[]>;
  listVersions(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredentialVersion[]>;
  findVersion(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
    credentialVersionId: ManagedCredentialVersionId,
  ): Promise<ManagedCredentialRecord | null>;
}
