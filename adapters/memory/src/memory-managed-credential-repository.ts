import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  DomainInvariantError,
  DuplicateManagedCredentialNameError,
  ManagedCredential,
  ManagedCredentialIdempotencyConflictError,
  ManagedCredentialVersion,
  type AppendManagedCredentialVersionInput,
  type AppendManagedCredentialVersionResult,
  type InsertManagedCredentialInput,
  type InsertManagedCredentialResult,
  type ManagedCredentialRecord,
  type ManagedCredentialRepository,
  type SaveManagedCredentialLifecycleInput,
  type SaveManagedCredentialVersionLifecycleInput,
  type SecurityAuditEvent,
} from "@osva/domain";

export class MemoryManagedCredentialRepository implements ManagedCredentialRepository {
  readonly auditEvents: SecurityAuditEvent[] = [];
  private readonly credentials = new Map<string, ManagedCredential>();
  private readonly versions: ManagedCredentialVersion[] = [];
  private readonly fingerprints = new Map<string, Uint8Array>();

  async insertCredential(
    input: InsertManagedCredentialInput,
  ): Promise<InsertManagedCredentialResult> {
    const key = input.credential.idempotencyKey;
    if (key !== undefined) {
      const existing = [...this.credentials.values()].find(
        (credential) =>
          credential.workspaceId === input.credential.workspaceId &&
          credential.idempotencyKey === key,
      );
      if (existing !== undefined) {
        const version = this.versions.find(
          (candidate) => candidate.credentialId === existing.id,
        );
        if (
          version === undefined ||
          !fingerprintsMatch(
            this.fingerprints.get(version.id),
            input.idempotencyFingerprint,
          )
        ) {
          throw new ManagedCredentialIdempotencyConflictError();
        }
        return { outcome: "replay", record: { credential: existing, version } };
      }
    }

    const named = [...this.credentials.values()].find(
      (credential) =>
        credential.workspaceId === input.credential.workspaceId &&
        credential.name === input.credential.name,
    );
    if (named !== undefined) {
      throw new DuplicateManagedCredentialNameError(
        input.credential.workspaceId,
      );
    }

    this.credentials.set(input.credential.id, input.credential);
    this.versions.push(input.version);
    this.remember(input.version.id, input.idempotencyFingerprint);
    this.auditEvents.push(input.auditEvent);
    return { outcome: "created" };
  }

  async appendVersion(
    input: AppendManagedCredentialVersionInput,
  ): Promise<AppendManagedCredentialVersionResult> {
    const key = input.version.idempotencyKey;
    if (key !== undefined) {
      const existing = this.versions.find(
        (version) =>
          version.credentialId === input.credential.id &&
          version.idempotencyKey === key,
      );
      if (existing !== undefined) {
        const credential = this.credentials.get(input.credential.id);
        if (
          credential === undefined ||
          existing.workspaceId !== input.credential.workspaceId ||
          !fingerprintsMatch(
            this.fingerprints.get(existing.id),
            input.idempotencyFingerprint,
          )
        ) {
          throw new ManagedCredentialIdempotencyConflictError();
        }
        return {
          outcome: "replay",
          record: { credential, version: existing },
        };
      }
    }

    if (
      this.versions.some(
        (version) =>
          version.credentialId === input.credential.id &&
          version.version === input.version.version,
      )
    ) {
      throw new DomainInvariantError(
        "Managed credential version already exists.",
      );
    }

    this.credentials.set(input.credential.id, input.credential);
    this.versions.push(input.version);
    this.remember(input.version.id, input.idempotencyFingerprint);
    this.auditEvents.push(input.auditEvent);
    return { outcome: "created" };
  }

  async saveLifecycle(
    input: SaveManagedCredentialLifecycleInput,
  ): Promise<void> {
    this.credentials.set(input.credential.id, input.credential);
    this.auditEvents.push(input.auditEvent);
  }

  async saveVersionLifecycle(
    input: SaveManagedCredentialVersionLifecycleInput,
  ): Promise<void> {
    const index = this.versions.findIndex(
      (version) => version.id === input.version.id,
    );
    if (index === -1) {
      throw new DomainInvariantError("Managed credential version is missing.");
    }
    this.versions[index] = input.version;
    this.auditEvents.push(input.auditEvent);
  }

  async findByWorkspaceAndId(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ) {
    const credential = this.credentials.get(credentialId);
    if (credential === undefined || credential.workspaceId !== workspaceId) {
      return null;
    }
    return credential;
  }

  async listByWorkspaceId(workspaceId: WorkspaceId) {
    return [...this.credentials.values()]
      .filter((credential) => credential.workspaceId === workspaceId)
      .sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      );
  }

  async listVersions(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ) {
    return this.versions
      .filter(
        (version) =>
          version.workspaceId === workspaceId &&
          version.credentialId === credentialId,
      )
      .sort((left, right) => left.version - right.version);
  }

  async findVersion(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
    credentialVersionId: ManagedCredentialVersionId,
  ): Promise<ManagedCredentialRecord | null> {
    const version = this.versions.find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.credentialId === credentialId &&
        candidate.id === credentialVersionId,
    );
    if (version === undefined) {
      return null;
    }
    const credential = await this.findByWorkspaceAndId(
      workspaceId,
      credentialId,
    );
    if (credential === null) {
      return null;
    }
    return { credential, version };
  }

  private remember(
    versionId: string,
    fingerprint: Uint8Array | undefined,
  ): void {
    if (fingerprint !== undefined) {
      this.fingerprints.set(versionId, Uint8Array.from(fingerprint));
    }
  }
}

function fingerprintsMatch(
  stored: Uint8Array | undefined,
  next: Uint8Array | undefined,
): boolean {
  if (
    stored === undefined ||
    next === undefined ||
    stored.length !== next.length
  ) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < stored.length; index += 1) {
    difference |= (stored[index] ?? 0) ^ (next[index] ?? 0);
  }
  return difference === 0;
}
