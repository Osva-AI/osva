import type {
  ManagedCredentialId,
  ManagedCredentialPurpose,
  ManagedCredentialVersionId,
  ManagedCredentialVersionStatus,
  ModelProvider,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  CREDENTIAL_ENCRYPTION_FORMAT_VERSION,
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_VERSION_STATUSES,
} from "@osva-ai/contracts";

import {
  DomainInvariantError,
  ManagedCredentialLifecycleError,
} from "./errors.js";
import { copyInstant, requirePositiveInteger } from "./internals.js";

export interface ManagedCredentialVersionProps {
  readonly id: ManagedCredentialVersionId;
  readonly credentialId: ManagedCredentialId;
  readonly workspaceId: WorkspaceId;
  readonly version: number;
  readonly status: ManagedCredentialVersionStatus;
  readonly approvedCustomEndpoint?: string;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly encryptionFormatVersion: number;
  readonly keyId: string;
  readonly ciphertext: Buffer;
  readonly nonce: Buffer;
  readonly authTag: Buffer;
  readonly idempotencyKey?: string;
  readonly createdAt: Date;
  readonly revokedAt?: Date;
  readonly createdBySubject?: string;
}

export class ManagedCredentialVersion {
  readonly id: ManagedCredentialVersionId;
  readonly credentialId: ManagedCredentialId;
  readonly workspaceId: WorkspaceId;
  readonly version: number;
  readonly status: ManagedCredentialVersionStatus;
  readonly approvedCustomEndpoint: string | undefined;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly encryptionFormatVersion: number;
  readonly keyId: string;
  readonly ciphertext: Buffer;
  readonly nonce: Buffer;
  readonly authTag: Buffer;
  readonly idempotencyKey: string | undefined;
  readonly createdAt: Date;
  readonly revokedAt: Date | undefined;
  readonly createdBySubject: string | undefined;

  private constructor(props: ManagedCredentialVersionProps) {
    this.id = props.id;
    this.credentialId = props.credentialId;
    this.workspaceId = props.workspaceId;
    this.version = props.version;
    this.status = props.status;
    this.approvedCustomEndpoint = props.approvedCustomEndpoint;
    this.purpose = props.purpose;
    this.provider = props.provider;
    this.encryptionFormatVersion = props.encryptionFormatVersion;
    this.keyId = props.keyId;
    this.ciphertext = props.ciphertext;
    this.nonce = props.nonce;
    this.authTag = props.authTag;
    this.idempotencyKey = props.idempotencyKey;
    this.createdAt = props.createdAt;
    this.revokedAt = props.revokedAt;
    this.createdBySubject = props.createdBySubject;
  }

  static create(
    props: ManagedCredentialVersionProps,
  ): ManagedCredentialVersion {
    if (!props.id || !props.credentialId || !props.workspaceId) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion identity is required.",
      );
    }
    if (props.purpose !== MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion.purpose is invalid.",
      );
    }
    if (
      props.encryptionFormatVersion !== CREDENTIAL_ENCRYPTION_FORMAT_VERSION
    ) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion.encryptionFormatVersion is unsupported.",
      );
    }
    if (props.nonce.length !== 12 || props.authTag.length !== 16) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion encryption framing is invalid.",
      );
    }
    if (props.ciphertext.length === 0 || props.keyId.trim().length === 0) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion ciphertext is invalid.",
      );
    }
    if (
      props.status !== MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE &&
      props.status !== MANAGED_CREDENTIAL_VERSION_STATUSES.REVOKED
    ) {
      throw new DomainInvariantError(
        "ManagedCredentialVersion.status is invalid.",
      );
    }

    return Object.freeze(
      new ManagedCredentialVersion({
        ...props,
        version: requirePositiveInteger(
          props.version,
          "ManagedCredentialVersion.version",
        ),
        keyId: props.keyId.trim(),
        ciphertext: Buffer.from(props.ciphertext),
        nonce: Buffer.from(props.nonce),
        authTag: Buffer.from(props.authTag),
        createdAt: copyInstant(props.createdAt),
        revokedAt:
          props.revokedAt === undefined
            ? undefined
            : copyInstant(props.revokedAt),
      }),
    );
  }

  revoke(now: Date): ManagedCredentialVersion {
    if (this.status !== MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE) {
      throw new ManagedCredentialLifecycleError(
        "Only an active credential version can be revoked.",
      );
    }
    return ManagedCredentialVersion.create({
      ...managedCredentialVersionProps(this),
      status: MANAGED_CREDENTIAL_VERSION_STATUSES.REVOKED,
      revokedAt: now,
    });
  }
}

function managedCredentialVersionProps(
  version: ManagedCredentialVersion,
): ManagedCredentialVersionProps {
  return {
    id: version.id,
    credentialId: version.credentialId,
    workspaceId: version.workspaceId,
    version: version.version,
    status: version.status,
    approvedCustomEndpoint: version.approvedCustomEndpoint,
    purpose: version.purpose,
    provider: version.provider,
    encryptionFormatVersion: version.encryptionFormatVersion,
    keyId: version.keyId,
    ciphertext: version.ciphertext,
    nonce: version.nonce,
    authTag: version.authTag,
    idempotencyKey: version.idempotencyKey,
    createdAt: version.createdAt,
    revokedAt: version.revokedAt,
    createdBySubject: version.createdBySubject,
  };
}
