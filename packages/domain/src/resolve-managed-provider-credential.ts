import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  ModelProvider,
  ModelProviderConnectionEndpoint,
  ProviderCredentialResolutionPurpose,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_STATUSES,
  MANAGED_CREDENTIAL_VERSION_STATUSES,
  credentialEndpointRequiresExplicitAuthorization,
  normalizeProviderCredentialEndpoint,
} from "@osva-ai/contracts";

import {
  CredentialDecryptionError,
  CredentialEncryptionUnavailableError,
  ManagedCredentialLifecycleError,
  ManagedCredentialVersionNotFoundError,
  ProviderCredentialEndpointRejectedError,
} from "./errors.js";
import {
  MANAGED_CREDENTIAL_AUDIT,
  buildManagedCredentialAuditEvent,
} from "./managed-credential-audit.js";
import type { CredentialEncryptor } from "./ports/credential-encryptor.js";
import type { ManagedCredentialRepository } from "./ports/managed-credential-repository.js";
import type { SecurityAuditEventRepository } from "./ports/security-audit-event-repository.js";
import type { SecurityAuditEventId } from "@osva-ai/contracts";

export interface ResolveManagedProviderCredentialDependencies {
  readonly credentials: ManagedCredentialRepository;
  readonly encryptor: CredentialEncryptor | undefined;
  readonly securityAuditEvents: SecurityAuditEventRepository;
  readonly clock: { now(): Date };
  readonly ids: { createId(): string };
}

/**
 * Internal plaintext resolution for an explicitly authorized provider use.
 * There is no public decrypt API.
 */
export class ResolveManagedProviderCredential {
  constructor(
    private readonly deps: ResolveManagedProviderCredentialDependencies,
  ) {}

  async resolve(input: {
    readonly workspaceId: WorkspaceId;
    readonly credentialId: ManagedCredentialId;
    readonly credentialVersionId: ManagedCredentialVersionId;
    readonly provider: ModelProvider;
    readonly endpoint: ModelProviderConnectionEndpoint | undefined;
    readonly purpose: ProviderCredentialResolutionPurpose;
  }): Promise<string> {
    if (this.deps.encryptor === undefined) {
      throw new CredentialEncryptionUnavailableError();
    }

    const record = await this.deps.credentials.findVersion(
      input.workspaceId,
      input.credentialId,
      input.credentialVersionId,
    );
    if (record === null) {
      await this.audit(input, "not_found");
      throw new ManagedCredentialVersionNotFoundError(
        input.credentialVersionId,
      );
    }

    if (
      record.credential.workspaceId !== input.workspaceId ||
      record.version.workspaceId !== input.workspaceId ||
      record.credential.id !== input.credentialId ||
      record.version.credentialId !== input.credentialId
    ) {
      await this.audit(input, "workspace_mismatch");
      throw new ManagedCredentialVersionNotFoundError(
        input.credentialVersionId,
      );
    }

    if (record.credential.status !== MANAGED_CREDENTIAL_STATUSES.ACTIVE) {
      await this.audit(input, record.credential.status.toLowerCase());
      throw new ManagedCredentialLifecycleError(
        "The managed credential cannot be resolved.",
      );
    }

    if (record.version.status !== MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE) {
      await this.audit(input, "version_revoked");
      throw new ManagedCredentialLifecycleError(
        "The managed credential cannot be resolved.",
      );
    }

    if (
      record.credential.purpose !==
        MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY ||
      record.credential.provider !== input.provider ||
      record.version.provider !== input.provider ||
      record.version.purpose !== record.credential.purpose
    ) {
      await this.audit(input, "purpose_mismatch");
      throw new ManagedCredentialLifecycleError(
        "The managed credential cannot be resolved.",
      );
    }

    const custom = credentialEndpointRequiresExplicitAuthorization(
      input.provider,
      input.endpoint,
    );
    if (custom) {
      const approved = normalizeProviderCredentialEndpoint(
        input.endpoint?.baseUrl ?? "",
      );
      if (
        approved === undefined ||
        input.endpoint?.authorizeCredentialUse !== true ||
        record.credential.allowsCustomEndpoints !== true ||
        record.version.approvedCustomEndpoint !== approved
      ) {
        await this.audit(input, "endpoint_rejected");
        throw new ProviderCredentialEndpointRejectedError();
      }
    }

    if (record.version.keyId !== this.deps.encryptor.keyId) {
      await this.audit(input, "encryption_key_unavailable");
      throw new CredentialEncryptionUnavailableError();
    }

    let plaintext: string;
    try {
      plaintext = this.deps.encryptor.decrypt({
        formatVersion: 1,
        keyId: record.version.keyId,
        ciphertext: record.version.ciphertext,
        nonce: record.version.nonce,
        authTag: record.version.authTag,
        workspaceId: record.version.workspaceId,
        credentialId: record.version.credentialId,
        credentialVersionId: record.version.id,
        purpose: record.version.purpose,
        provider: record.version.provider,
      });
    } catch (error) {
      await this.audit(input, "decryption_failed");
      if (error instanceof CredentialDecryptionError) {
        throw error;
      }
      throw new CredentialDecryptionError();
    }

    if (plaintext.length === 0) {
      await this.audit(input, "decryption_failed");
      throw new CredentialDecryptionError();
    }

    return plaintext;
  }

  private async audit(
    input: {
      readonly workspaceId: WorkspaceId;
      readonly credentialId: ManagedCredentialId;
      readonly purpose: ProviderCredentialResolutionPurpose;
    },
    reason: string,
  ): Promise<void> {
    try {
      await this.deps.securityAuditEvents.append(
        buildManagedCredentialAuditEvent({
          id: this.deps.ids.createId() as SecurityAuditEventId,
          eventType: MANAGED_CREDENTIAL_AUDIT.resolutionDenied,
          occurredAt: this.deps.clock.now(),
          workspaceId: input.workspaceId,
          actorSubjectId: "runtime",
          credentialId: input.credentialId,
          action: input.purpose,
          reason,
        }),
      );
    } catch {
      // Resolution failure must not depend on audit persistence.
    }
  }
}
