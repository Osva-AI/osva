import type {
  ManagedCredentialId,
  ManagedCredentialMetadataV1,
  ManagedCredentialPurpose,
  ManagedCredentialVersionId,
  ManagedCredentialVersionMetadataV1,
  ModelProvider,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  AUTHORIZATION_ACTIONS,
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_SECRET_MAX_LENGTH,
  MANAGED_CREDENTIAL_STATUSES,
  MANAGED_CREDENTIAL_VERSION_STATUSES,
  MODEL_PROVIDERS,
  normalizeProviderCredentialEndpoint,
} from "@osva-ai/contracts";

import {
  controlPlaneAuditActor,
  controlPlaneWorkspaceId,
  requireControlPlaneAuthorization,
  type ControlPlaneScope,
} from "./control-plane.js";
import { CONTROL_PLANE_RESOURCE_KINDS } from "./control-plane-resource-kinds.js";
import {
  CredentialEncryptionUnavailableError,
  DomainInvariantError,
  ManagedCredentialNotFoundError,
  ManagedCredentialVersionNotFoundError,
} from "./errors.js";
import { PermissionDeniedError } from "./security-errors.js";
import { ManagedCredential } from "./managed-credential.js";
import {
  MANAGED_CREDENTIAL_AUDIT,
  buildManagedCredentialAuditEvent,
} from "./managed-credential-audit.js";
import { ManagedCredentialVersion } from "./managed-credential-version.js";
import {
  toManagedCredentialMetadata,
  toManagedCredentialVersionMetadata,
} from "./managed-credential-metadata.js";
import type { CredentialEncryptor } from "./ports/credential-encryptor.js";
import type { ManagedCredentialRepository } from "./ports/managed-credential-repository.js";
import type { SecurityAuditEventRepository } from "./ports/security-audit-event-repository.js";
import type { SecurityAuditEventId } from "@osva-ai/contracts";

const CREDENTIAL_RESOURCE = {
  kind: CONTROL_PLANE_RESOURCE_KINDS.managedCredential,
};

export interface ManagedCredentialApplicationDependencies {
  readonly credentials: ManagedCredentialRepository;
  readonly encryptor: CredentialEncryptor | undefined;
  readonly securityAuditEvents: SecurityAuditEventRepository;
  readonly clock: { now(): Date };
  readonly ids: { createId(): string };
}

export interface CreateManagedCredentialCommand {
  readonly name: string;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly secret: string;
  readonly allowsCustomEndpoints?: boolean;
  readonly approvedCustomEndpoint?: string;
  readonly idempotencyKey?: string;
}

export interface RotateManagedCredentialCommand {
  readonly credentialId: ManagedCredentialId;
  readonly secret: string;
  readonly allowsCustomEndpoints?: boolean;
  readonly approvedCustomEndpoint?: string;
  readonly idempotencyKey?: string;
}

export interface ManagedCredentialMutationResult {
  readonly outcome: "created" | "replay";
  readonly credential: ManagedCredentialMetadataV1;
  readonly version: ManagedCredentialVersionMetadataV1;
}

export class ManagedCredentialApplication {
  constructor(
    private readonly deps: ManagedCredentialApplicationDependencies,
  ) {}

  async create(
    scope: ControlPlaneScope,
    command: CreateManagedCredentialCommand,
  ): Promise<ManagedCredentialMutationResult> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      {
        action: "create",
      },
    );
    const allowsCustomEndpoints = command.allowsCustomEndpoints === true;
    if (allowsCustomEndpoints) {
      await this.authorize(scope, AUTHORIZATION_ACTIONS.ADMIN, {
        action: "create_custom_endpoint",
      });
    }
    const approvedCustomEndpoint = this.approvedDestination({
      allowsCustomEndpoints,
      approvedCustomEndpoint: command.approvedCustomEndpoint,
    });
    this.assertSecret(command.secret);
    this.assertProvider(command.provider);
    if (command.purpose !== MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY) {
      throw new DomainInvariantError("Managed credential purpose is invalid.");
    }

    const encryptor = this.requireEncryptor();
    const now = this.deps.clock.now();
    const actor = controlPlaneAuditActor(scope);
    const credentialId = this.deps.ids.createId() as ManagedCredentialId;
    const versionId = this.deps.ids.createId() as ManagedCredentialVersionId;
    const ciphertext = encryptor.encrypt({
      workspaceId,
      credentialId,
      credentialVersionId: versionId,
      purpose: command.purpose,
      provider: command.provider,
      plaintext: command.secret,
    });
    const credential = ManagedCredential.create({
      id: credentialId,
      workspaceId,
      name: command.name,
      purpose: command.purpose,
      provider: command.provider,
      status: MANAGED_CREDENTIAL_STATUSES.ACTIVE,
      allowsCustomEndpoints,
      currentVersion: 1,
      idempotencyKey: command.idempotencyKey,
      createdAt: now,
      updatedAt: now,
      createdBySubject: actor.subjectId,
    });
    const version = ManagedCredentialVersion.create({
      id: versionId,
      credentialId,
      workspaceId,
      version: 1,
      status: MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE,
      approvedCustomEndpoint,
      purpose: command.purpose,
      provider: command.provider,
      encryptionFormatVersion: ciphertext.formatVersion,
      keyId: ciphertext.keyId,
      ciphertext: ciphertext.ciphertext,
      nonce: ciphertext.nonce,
      authTag: ciphertext.authTag,
      idempotencyKey: command.idempotencyKey,
      createdAt: now,
      createdBySubject: actor.subjectId,
    });
    const result = await this.deps.credentials.insertCredential({
      credential,
      version,
      idempotencyFingerprint:
        command.idempotencyKey === undefined
          ? undefined
          : encryptor.fingerprint(
              fingerprintMaterial([
                command.purpose,
                command.provider,
                command.name.trim(),
                allowsCustomEndpoints ? "1" : "0",
                approvedCustomEndpoint ?? "",
                command.secret,
              ]),
            ),
      auditEvent: buildManagedCredentialAuditEvent({
        id: this.deps.ids.createId() as SecurityAuditEventId,
        eventType: MANAGED_CREDENTIAL_AUDIT.created,
        occurredAt: now,
        workspaceId,
        actorUserId: actor.actorUserId,
        actorSubjectId: actor.subjectId,
        credentialId,
        action: "create",
      }),
    });
    const record =
      result.outcome === "created" ? { credential, version } : result.record;
    return {
      outcome: result.outcome,
      credential: toManagedCredentialMetadata(record.credential),
      version: toManagedCredentialVersionMetadata(record.version),
    };
  }

  async get(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
  ): Promise<{
    readonly credential: ManagedCredentialMetadataV1;
    readonly versions: readonly ManagedCredentialVersionMetadataV1[];
  }> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      {
        action: "read",
        credentialId,
      },
    );
    const credential = await this.requireCredential(workspaceId, credentialId);
    const versions = await this.deps.credentials.listVersions(
      workspaceId,
      credentialId,
    );
    return {
      credential: toManagedCredentialMetadata(credential),
      versions: versions.map(toManagedCredentialVersionMetadata),
    };
  }

  async list(
    scope: ControlPlaneScope,
  ): Promise<readonly ManagedCredentialMetadataV1[]> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      {
        action: "list",
      },
    );
    const credentials =
      await this.deps.credentials.listByWorkspaceId(workspaceId);
    return credentials.map(toManagedCredentialMetadata);
  }

  async rotate(
    scope: ControlPlaneScope,
    command: RotateManagedCredentialCommand,
  ): Promise<ManagedCredentialMutationResult> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      {
        action: "rotate",
        credentialId: command.credentialId,
      },
    );
    this.assertSecret(command.secret);
    const existing = await this.requireCredential(
      workspaceId,
      command.credentialId,
    );
    const allowsCustomEndpoints =
      command.allowsCustomEndpoints === undefined
        ? existing.allowsCustomEndpoints
        : command.allowsCustomEndpoints === true;
    if (allowsCustomEndpoints && !existing.allowsCustomEndpoints) {
      await this.authorize(scope, AUTHORIZATION_ACTIONS.ADMIN, {
        action: "rotate_custom_endpoint",
        credentialId: command.credentialId,
      });
    }
    const currentVersions = await this.deps.credentials.listVersions(
      workspaceId,
      existing.id,
    );
    const currentVersion = currentVersions.find(
      (version) => version.version === existing.currentVersion,
    );
    const approvedCustomEndpoint = this.approvedDestination({
      allowsCustomEndpoints,
      approvedCustomEndpoint:
        command.approvedCustomEndpoint ??
        currentVersion?.approvedCustomEndpoint,
    });
    if (
      allowsCustomEndpoints &&
      approvedCustomEndpoint !== currentVersion?.approvedCustomEndpoint
    ) {
      await this.authorize(scope, AUTHORIZATION_ACTIONS.ADMIN, {
        action: "rotate_custom_endpoint_destination",
        credentialId: command.credentialId,
      });
    }

    const encryptor = this.requireEncryptor();
    const now = this.deps.clock.now();
    const actor = controlPlaneAuditActor(scope);
    const versionId = this.deps.ids.createId() as ManagedCredentialVersionId;
    const nextVersion = existing.currentVersion + 1;
    const ciphertext = encryptor.encrypt({
      workspaceId,
      credentialId: existing.id,
      credentialVersionId: versionId,
      purpose: existing.purpose,
      provider: existing.provider,
      plaintext: command.secret,
    });
    const credential = existing.withRotation({
      currentVersion: nextVersion,
      allowsCustomEndpoints,
      updatedAt: now,
    });
    const version = ManagedCredentialVersion.create({
      id: versionId,
      credentialId: existing.id,
      workspaceId,
      version: nextVersion,
      status: MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE,
      approvedCustomEndpoint,
      purpose: existing.purpose,
      provider: existing.provider,
      encryptionFormatVersion: ciphertext.formatVersion,
      keyId: ciphertext.keyId,
      ciphertext: ciphertext.ciphertext,
      nonce: ciphertext.nonce,
      authTag: ciphertext.authTag,
      idempotencyKey: command.idempotencyKey,
      createdAt: now,
      createdBySubject: actor.subjectId,
    });
    const result = await this.deps.credentials.appendVersion({
      credential,
      version,
      idempotencyFingerprint:
        command.idempotencyKey === undefined
          ? undefined
          : encryptor.fingerprint(
              fingerprintMaterial([
                existing.id,
                allowsCustomEndpoints ? "1" : "0",
                approvedCustomEndpoint ?? "",
                command.secret,
              ]),
            ),
      auditEvent: buildManagedCredentialAuditEvent({
        id: this.deps.ids.createId() as SecurityAuditEventId,
        eventType: MANAGED_CREDENTIAL_AUDIT.versionCreated,
        occurredAt: now,
        workspaceId,
        actorUserId: actor.actorUserId,
        actorSubjectId: actor.subjectId,
        credentialId: existing.id,
        action: "rotate",
      }),
    });
    const record =
      result.outcome === "created" ? { credential, version } : result.record;
    return {
      outcome: result.outcome,
      credential: toManagedCredentialMetadata(record.credential),
      version: toManagedCredentialVersionMetadata(record.version),
    };
  }

  async disable(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredentialMetadataV1> {
    return this.transition(scope, credentialId, "disable", (credential, now) =>
      credential.disable(now),
    );
  }

  async enable(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredentialMetadataV1> {
    return this.transition(scope, credentialId, "enable", (credential, now) =>
      credential.enable(now),
    );
  }

  async revoke(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredentialMetadataV1> {
    return this.transition(scope, credentialId, "revoke", (credential, now) =>
      credential.revoke(now),
    );
  }

  async revokeVersion(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
    credentialVersionId: ManagedCredentialVersionId,
  ): Promise<ManagedCredentialVersionMetadataV1> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.ADMIN,
      {
        action: "revoke_version",
        credentialId,
      },
    );
    const record = await this.deps.credentials.findVersion(
      workspaceId,
      credentialId,
      credentialVersionId,
    );
    if (record === null) {
      throw new ManagedCredentialVersionNotFoundError(credentialVersionId);
    }
    const now = this.deps.clock.now();
    const actor = controlPlaneAuditActor(scope);
    const version = record.version.revoke(now);
    await this.deps.credentials.saveVersionLifecycle({
      version,
      auditEvent: buildManagedCredentialAuditEvent({
        id: this.deps.ids.createId() as SecurityAuditEventId,
        eventType: MANAGED_CREDENTIAL_AUDIT.versionRevoked,
        occurredAt: now,
        workspaceId,
        actorUserId: actor.actorUserId,
        actorSubjectId: actor.subjectId,
        credentialId,
        credentialVersionId,
        action: "revoke_version",
      }),
    });
    return toManagedCredentialVersionMetadata(version);
  }

  private async transition(
    scope: ControlPlaneScope,
    credentialId: ManagedCredentialId,
    action: "disable" | "enable" | "revoke",
    change: (credential: ManagedCredential, now: Date) => ManagedCredential,
  ): Promise<ManagedCredentialMetadataV1> {
    const workspaceId = await this.authorize(
      scope,
      AUTHORIZATION_ACTIONS.ADMIN,
      {
        action,
        credentialId,
      },
    );
    const existing = await this.requireCredential(workspaceId, credentialId);
    const now = this.deps.clock.now();
    const actor = controlPlaneAuditActor(scope);
    const credential = change(existing, now);
    const eventType =
      action === "disable"
        ? MANAGED_CREDENTIAL_AUDIT.disabled
        : action === "enable"
          ? MANAGED_CREDENTIAL_AUDIT.enabled
          : MANAGED_CREDENTIAL_AUDIT.revoked;
    await this.deps.credentials.saveLifecycle({
      credential,
      auditEvent: buildManagedCredentialAuditEvent({
        id: this.deps.ids.createId() as SecurityAuditEventId,
        eventType,
        occurredAt: now,
        workspaceId,
        actorUserId: actor.actorUserId,
        actorSubjectId: actor.subjectId,
        credentialId,
        action,
      }),
    });
    return toManagedCredentialMetadata(credential);
  }

  private async requireCredential(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ): Promise<ManagedCredential> {
    const credential = await this.deps.credentials.findByWorkspaceAndId(
      workspaceId,
      credentialId,
    );
    if (credential === null) {
      throw new ManagedCredentialNotFoundError(credentialId);
    }
    return credential;
  }

  private requireEncryptor(): CredentialEncryptor {
    if (this.deps.encryptor === undefined) {
      throw new CredentialEncryptionUnavailableError();
    }
    return this.deps.encryptor;
  }

  private approvedDestination(input: {
    readonly allowsCustomEndpoints: boolean;
    readonly approvedCustomEndpoint: string | undefined;
  }): string | undefined {
    if (!input.allowsCustomEndpoints) {
      if (input.approvedCustomEndpoint !== undefined) {
        throw new DomainInvariantError(
          "Custom endpoint authorization is invalid.",
        );
      }
      return undefined;
    }
    const normalized = normalizeProviderCredentialEndpoint(
      input.approvedCustomEndpoint ?? "",
    );
    if (normalized === undefined) {
      throw new DomainInvariantError(
        "Custom endpoint authorization is invalid.",
      );
    }
    return normalized;
  }

  private assertSecret(secret: string): void {
    if (
      secret.length === 0 ||
      secret.length > MANAGED_CREDENTIAL_SECRET_MAX_LENGTH
    ) {
      throw new DomainInvariantError("Managed credential secret is invalid.");
    }
  }

  private assertProvider(provider: ModelProvider): void {
    if (!(MODEL_PROVIDERS as readonly string[]).includes(provider)) {
      throw new DomainInvariantError("Managed credential provider is invalid.");
    }
  }

  private async authorize(
    scope: ControlPlaneScope,
    action: (typeof AUTHORIZATION_ACTIONS)[keyof typeof AUTHORIZATION_ACTIONS],
    details: {
      readonly action: string;
      readonly credentialId?: ManagedCredentialId;
    },
  ): Promise<WorkspaceId> {
    try {
      const workspaceId = controlPlaneWorkspaceId(scope);
      requireControlPlaneAuthorization(scope, action, CREDENTIAL_RESOURCE);
      return workspaceId;
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        await this.auditDenial(scope, details);
      }
      throw error;
    }
  }

  private async auditDenial(
    scope: ControlPlaneScope,
    details: {
      readonly action: string;
      readonly credentialId?: ManagedCredentialId;
    },
  ): Promise<void> {
    try {
      const actor = controlPlaneAuditActor(scope);
      await this.deps.securityAuditEvents.append(
        buildManagedCredentialAuditEvent({
          id: this.deps.ids.createId() as SecurityAuditEventId,
          eventType: MANAGED_CREDENTIAL_AUDIT.authorizationDenied,
          occurredAt: this.deps.clock.now(),
          workspaceId: actor.workspaceId,
          actorUserId: actor.actorUserId,
          actorSubjectId: actor.subjectId,
          credentialId: details.credentialId,
          action: details.action,
          reason: "permission_denied",
        }),
      );
    } catch {
      // Authorization denial must still be returned when audit persistence fails.
    }
  }
}

function fingerprintMaterial(parts: readonly string[]): Buffer {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const value = Buffer.from(part, "utf8");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(value.length);
    chunks.push(length, value);
  }
  return Buffer.concat(chunks);
}
