import type {
  ManagedCredentialId,
  ManagedCredentialPurpose,
  ManagedCredentialStatus,
  ModelProvider,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  MANAGED_CREDENTIAL_NAME_MAX_LENGTH,
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_STATUSES,
} from "@osva-ai/contracts";

import { DomainInvariantError } from "./errors.js";
import { ManagedCredentialLifecycleError } from "./errors.js";
import {
  copyInstant,
  requireBoundedNonEmptyString,
  requirePositiveInteger,
} from "./internals.js";

export interface ManagedCredentialProps {
  readonly id: ManagedCredentialId;
  readonly workspaceId: WorkspaceId;
  readonly name: string;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly status: ManagedCredentialStatus;
  readonly allowsCustomEndpoints: boolean;
  readonly currentVersion: number;
  readonly idempotencyKey?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly disabledAt?: Date;
  readonly revokedAt?: Date;
  readonly createdBySubject?: string;
}

export class ManagedCredential {
  readonly id: ManagedCredentialId;
  readonly workspaceId: WorkspaceId;
  readonly name: string;
  readonly purpose: ManagedCredentialPurpose;
  readonly provider: ModelProvider;
  readonly status: ManagedCredentialStatus;
  readonly allowsCustomEndpoints: boolean;
  readonly currentVersion: number;
  readonly idempotencyKey: string | undefined;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly disabledAt: Date | undefined;
  readonly revokedAt: Date | undefined;
  readonly createdBySubject: string | undefined;

  private constructor(props: ManagedCredentialProps) {
    this.id = props.id;
    this.workspaceId = props.workspaceId;
    this.name = props.name;
    this.purpose = props.purpose;
    this.provider = props.provider;
    this.status = props.status;
    this.allowsCustomEndpoints = props.allowsCustomEndpoints;
    this.currentVersion = props.currentVersion;
    this.idempotencyKey = props.idempotencyKey;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
    this.disabledAt = props.disabledAt;
    this.revokedAt = props.revokedAt;
    this.createdBySubject = props.createdBySubject;
  }

  static create(props: ManagedCredentialProps): ManagedCredential {
    if (!props.id) {
      throw new DomainInvariantError("ManagedCredential.id is required.");
    }
    if (!props.workspaceId) {
      throw new DomainInvariantError(
        "ManagedCredential.workspaceId is required.",
      );
    }
    if (props.purpose !== MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY) {
      throw new DomainInvariantError("ManagedCredential.purpose is invalid.");
    }
    if (
      props.status !== MANAGED_CREDENTIAL_STATUSES.ACTIVE &&
      props.status !== MANAGED_CREDENTIAL_STATUSES.DISABLED &&
      props.status !== MANAGED_CREDENTIAL_STATUSES.REVOKED
    ) {
      throw new DomainInvariantError("ManagedCredential.status is invalid.");
    }

    return Object.freeze(
      new ManagedCredential({
        id: props.id,
        workspaceId: props.workspaceId,
        name: requireBoundedNonEmptyString(
          props.name.trim(),
          "ManagedCredential.name",
          MANAGED_CREDENTIAL_NAME_MAX_LENGTH,
        ),
        purpose: props.purpose,
        provider: props.provider,
        status: props.status,
        allowsCustomEndpoints: props.allowsCustomEndpoints === true,
        currentVersion: requirePositiveInteger(
          props.currentVersion,
          "ManagedCredential.currentVersion",
        ),
        idempotencyKey: props.idempotencyKey,
        createdAt: copyInstant(props.createdAt),
        updatedAt: copyInstant(props.updatedAt),
        disabledAt:
          props.disabledAt === undefined
            ? undefined
            : copyInstant(props.disabledAt),
        revokedAt:
          props.revokedAt === undefined
            ? undefined
            : copyInstant(props.revokedAt),
        createdBySubject: props.createdBySubject,
      }),
    );
  }

  disable(now: Date): ManagedCredential {
    if (this.status !== MANAGED_CREDENTIAL_STATUSES.ACTIVE) {
      throw new ManagedCredentialLifecycleError(
        "Only an active managed credential can be disabled.",
      );
    }
    return ManagedCredential.create({
      ...managedCredentialProps(this),
      status: MANAGED_CREDENTIAL_STATUSES.DISABLED,
      disabledAt: now,
      updatedAt: now,
    });
  }

  enable(now: Date): ManagedCredential {
    if (this.status !== MANAGED_CREDENTIAL_STATUSES.DISABLED) {
      throw new ManagedCredentialLifecycleError(
        "Only a disabled managed credential can be enabled.",
      );
    }
    return ManagedCredential.create({
      ...managedCredentialProps(this),
      status: MANAGED_CREDENTIAL_STATUSES.ACTIVE,
      disabledAt: undefined,
      updatedAt: now,
    });
  }

  revoke(now: Date): ManagedCredential {
    if (this.status === MANAGED_CREDENTIAL_STATUSES.REVOKED) {
      throw new ManagedCredentialLifecycleError(
        "A revoked managed credential cannot be revoked again.",
      );
    }
    return ManagedCredential.create({
      ...managedCredentialProps(this),
      status: MANAGED_CREDENTIAL_STATUSES.REVOKED,
      revokedAt: now,
      updatedAt: now,
    });
  }

  withRotation(input: {
    readonly currentVersion: number;
    readonly allowsCustomEndpoints: boolean;
    readonly updatedAt: Date;
  }): ManagedCredential {
    if (this.status !== MANAGED_CREDENTIAL_STATUSES.ACTIVE) {
      throw new ManagedCredentialLifecycleError(
        "Only an active managed credential can be rotated.",
      );
    }
    return ManagedCredential.create({
      ...managedCredentialProps(this),
      currentVersion: input.currentVersion,
      allowsCustomEndpoints: input.allowsCustomEndpoints,
      updatedAt: input.updatedAt,
    });
  }
}

function managedCredentialProps(
  credential: ManagedCredential,
): ManagedCredentialProps {
  return {
    id: credential.id,
    workspaceId: credential.workspaceId,
    name: credential.name,
    purpose: credential.purpose,
    provider: credential.provider,
    status: credential.status,
    allowsCustomEndpoints: credential.allowsCustomEndpoints,
    currentVersion: credential.currentVersion,
    idempotencyKey: credential.idempotencyKey,
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    disabledAt: credential.disabledAt,
    revokedAt: credential.revokedAt,
    createdBySubject: credential.createdBySubject,
  };
}
