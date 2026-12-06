import type { ModelProfileId, WorkspaceId } from "@osva-ai/contracts";

import { DomainInvariantError } from "./errors.js";
import { copyInstant, requireNonEmptyString } from "./internals.js";

export const MODEL_RESOURCE_LIFECYCLE_STATUSES = [
  "ACTIVE",
  "ARCHIVED",
] as const;

export type ModelResourceLifecycleStatus =
  (typeof MODEL_RESOURCE_LIFECYCLE_STATUSES)[number];

export interface ModelProfileProps {
  readonly id: ModelProfileId;
  readonly workspaceId: WorkspaceId;
  readonly key: string;
  readonly name: string;
  readonly status?: ModelResourceLifecycleStatus;
  readonly archivedAt?: Date;
  readonly createdAt: Date;
}

export class ModelProfile {
  readonly id: ModelProfileId;
  readonly workspaceId: WorkspaceId;
  readonly key: string;
  readonly name: string;
  readonly status: ModelResourceLifecycleStatus;
  readonly archivedAt: Date | undefined;
  readonly createdAt: Date;

  private constructor(props: ModelProfileProps) {
    this.id = props.id;
    this.workspaceId = props.workspaceId;
    this.key = props.key;
    this.name = props.name;
    this.status = props.status ?? "ACTIVE";
    this.archivedAt =
      this.status === "ARCHIVED" && props.archivedAt !== undefined
        ? copyInstant(props.archivedAt)
        : undefined;
    this.createdAt = props.createdAt;
  }

  static create(props: ModelProfileProps): ModelProfile {
    if (!props.id) {
      throw new DomainInvariantError("ModelProfile.id is required.");
    }

    if (!props.workspaceId) {
      throw new DomainInvariantError("ModelProfile.workspaceId is required.");
    }

    return Object.freeze(
      new ModelProfile({
        id: props.id,
        workspaceId: props.workspaceId,
        key: requireNonEmptyString(props.key, "ModelProfile.key"),
        name: requireNonEmptyString(props.name, "ModelProfile.name"),
        status: props.status ?? "ACTIVE",
        archivedAt: props.archivedAt,
        createdAt: copyInstant(props.createdAt),
      }),
    );
  }

  withName(name: string): ModelProfile {
    return ModelProfile.create({
      id: this.id,
      workspaceId: this.workspaceId,
      key: this.key,
      name,
      status: this.status,
      archivedAt: this.archivedAt,
      createdAt: this.createdAt,
    });
  }

  withLifecycle(
    status: ModelResourceLifecycleStatus,
    archivedAt: Date,
  ): ModelProfile {
    return ModelProfile.create({
      id: this.id,
      workspaceId: this.workspaceId,
      key: this.key,
      name: this.name,
      status,
      archivedAt: status === "ARCHIVED" ? archivedAt : undefined,
      createdAt: this.createdAt,
    });
  }
}
