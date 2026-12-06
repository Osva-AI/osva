import type {
  ModelProfileId,
  ModelProfileVersionId,
  ModelProfileVersionPricing,
  ModelProvider,
  ModelProviderConnectionVersionId,
  SecurityAuditEventId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  AUTHORIZATION_ACTIONS,
  isManagedSecretReference,
  SECURITY_AUDIT_EVENT_TYPES,
} from "@osva-ai/contracts";

import {
  DomainInvariantError,
  ModelProfileNotFoundError,
  ModelProfileVersionNotFoundError,
  ModelProviderConnectionBindingError,
  ModelProviderConnectionNotFoundError,
  ModelProviderConnectionVersionNotFoundError,
  ModelResourceArchivedError,
  WorkspaceNotFoundError,
} from "./errors.js";
import { buildModelResourceAuditEvent } from "./model-resource-audit.js";
import type {
  ModelResourceDependencyReport,
  ModelResourceUsageSummary,
} from "./model-resource-dependency.js";
import type { ModelResourceLifecycle } from "./ports/model-resource-lifecycle.js";
import type { SecurityAuditEventRepository } from "./ports/security-audit-event-repository.js";
import { ModelProfile } from "./model-profile.js";
import type { ModelProfileVersion } from "./model-profile-version.js";
import type { ModelProfileRepository } from "./ports/model-profile-repository.js";
import type { ModelConnectivityVerificationRepository } from "./ports/model-connectivity-verification-repository.js";
import type { ModelProviderConnectionRepository } from "./ports/model-provider-connection-repository.js";
import { verificationBindingMatches } from "./model-connectivity-verification.js";
import {
  applyNormalizedVerification,
  normalizeConnectivityVerificationOutcome,
  staleConnectivityFailureCode,
  toPublicModelConnectivityVerificationDiagnostics,
} from "./connectivity-verification-presentation.js";
import {
  createManagedCredentialVersionLookup,
  resolveProfileVersionCredentialUsable,
} from "./model-provider-connection-verification-views.js";
import type { ManagedCredentialRepository } from "./ports/managed-credential-repository.js";
import type { WorkspaceRepository } from "./ports/workspace-repository.js";
import {
  controlPlaneWorkspaceId,
  requireControlPlaneAuthorization,
  type ControlPlaneScope,
} from "./control-plane.js";
import { CONTROL_PLANE_RESOURCE_KINDS } from "./control-plane-resource-kinds.js";

const MODEL_PROFILE_RESOURCE = {
  kind: CONTROL_PLANE_RESOURCE_KINDS.modelProfile,
};

export interface ModelProfileApplicationClock {
  now(): Date;
}

export interface ModelProfileApplicationIds {
  createId(): string;
}

export interface ModelProfileApplicationDependencies {
  readonly modelProfiles: ModelProfileRepository;
  readonly modelProviderConnections?: ModelProviderConnectionRepository;
  readonly workspaces: WorkspaceRepository;
  readonly clock: ModelProfileApplicationClock;
  readonly ids: ModelProfileApplicationIds;
  readonly lifecycle?: ModelResourceLifecycle;
  readonly securityAuditEvents?: SecurityAuditEventRepository;
  readonly connectivityVerifications?: ModelConnectivityVerificationRepository;
  readonly managedCredentials?: ManagedCredentialRepository;
}

export interface CreateModelProfileCommand {
  readonly workspaceId: WorkspaceId;
  readonly key: string;
  readonly name: string;
}

export interface UpdateModelProfileMetadataCommand {
  readonly modelProfileId: ModelProfileId;
  readonly name: string;
}

export interface AppendModelProfileVersionCommand {
  readonly modelProfileId: ModelProfileId;
  readonly provider: ModelProvider;
  readonly model: string;
  readonly modelProviderConnectionVersionId?: ModelProviderConnectionVersionId;
  readonly pricing?: ModelProfileVersionPricing;
}

export interface GetModelProfileVersionCommand {
  readonly modelProfileId: ModelProfileId;
  readonly modelProfileVersionId: ModelProfileVersionId;
}

export class CreateModelProfile {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: CreateModelProfileCommand,
  ): Promise<ModelProfile> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      MODEL_PROFILE_RESOURCE,
    );
    const workspaceId = controlPlaneWorkspaceId(scope);
    const workspace = await this.deps.workspaces.findById(workspaceId);
    if (workspace === null) {
      throw new WorkspaceNotFoundError(workspaceId);
    }

    const profile = ModelProfile.create({
      id: this.deps.ids.createId() as ModelProfileId,
      workspaceId,
      key: command.key,
      name: command.name,
      createdAt: this.deps.clock.now(),
    });

    await this.deps.modelProfiles.saveModelProfile(profile);
    return profile;
  }
}

export class GetModelProfile {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<ModelProfile> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    const profile =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        modelProfileId,
      );
    if (profile === null) {
      throw new ModelProfileNotFoundError(modelProfileId);
    }

    return profile;
  }
}

export class ListModelProfiles {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(scope: ControlPlaneScope): Promise<ModelProfile[]> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    return this.deps.modelProfiles.listModelProfilesByWorkspaceId(
      controlPlaneWorkspaceId(scope),
    );
  }
}

export class UpdateModelProfileMetadata {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: UpdateModelProfileMetadataCommand,
  ): Promise<ModelProfile> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      MODEL_PROFILE_RESOURCE,
    );
    const existing =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        command.modelProfileId,
      );
    if (existing === null) {
      throw new ModelProfileNotFoundError(command.modelProfileId);
    }

    const updated = await this.deps.modelProfiles.updateModelProfileMetadata(
      command.modelProfileId,
      { name: command.name },
    );
    if (updated === null) {
      throw new ModelProfileNotFoundError(command.modelProfileId);
    }

    await recordModelResourceAudit(this.deps, scope, {
      eventType: SECURITY_AUDIT_EVENT_TYPES.MODEL_PROFILE_RENAMED,
      resourceKind: "model_profile",
      resourceId: updated.id,
      name: updated.name,
      action: "rename",
    });
    return updated;
  }
}

export class ArchiveModelProfile {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<ModelProfile> {
    return changeModelProfileLifecycle(
      this.deps,
      scope,
      modelProfileId,
      "ARCHIVED",
    );
  }
}

export class RestoreModelProfile {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<ModelProfile> {
    return changeModelProfileLifecycle(
      this.deps,
      scope,
      modelProfileId,
      "ACTIVE",
    );
  }
}

export class DeleteModelProfile {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<void> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.ADMIN,
      MODEL_PROFILE_RESOURCE,
    );
    if (this.deps.lifecycle === undefined) {
      throw new DomainInvariantError(
        "Model resource deletion requires dependency inspection.",
      );
    }
    const existing =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        modelProfileId,
      );
    if (existing === null) {
      throw new ModelProfileNotFoundError(modelProfileId);
    }
    const occurredAt = this.deps.clock.now();
    await this.deps.lifecycle.deleteModelProfile({
      workspaceId: existing.workspaceId,
      modelProfileId,
      name: existing.name,
      auditEvent: buildModelResourceAuditEvent({
        id: this.deps.ids.createId() as SecurityAuditEventId,
        eventType: SECURITY_AUDIT_EVENT_TYPES.MODEL_PROFILE_DELETED,
        occurredAt,
        scope,
        resourceKind: "model_profile",
        resourceId: existing.id,
        name: existing.name,
        action: "delete",
      }),
    });
  }
}

export class InspectModelProfileDependencies {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<ModelResourceDependencyReport> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    if (this.deps.lifecycle === undefined) {
      throw new DomainInvariantError(
        "Model resource dependency inspection is not available.",
      );
    }
    return this.deps.lifecycle.inspectModelProfile(
      controlPlaneWorkspaceId(scope),
      modelProfileId,
    );
  }
}

export class SummarizeModelResourceUsage {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(scope: ControlPlaneScope): Promise<ModelResourceUsageSummary> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    if (this.deps.lifecycle === undefined) {
      return {
        complete: false,
        modelProfiles: [],
        modelProviderConnections: [],
      };
    }
    return this.deps.lifecycle.summarize(controlPlaneWorkspaceId(scope));
  }
}

async function changeModelProfileLifecycle(
  deps: ModelProfileApplicationDependencies,
  scope: ControlPlaneScope,
  modelProfileId: ModelProfileId,
  status: "ACTIVE" | "ARCHIVED",
): Promise<ModelProfile> {
  requireControlPlaneAuthorization(
    scope,
    AUTHORIZATION_ACTIONS.WRITE,
    MODEL_PROFILE_RESOURCE,
  );
  const existing = await deps.modelProfiles.findModelProfileByWorkspaceAndId(
    controlPlaneWorkspaceId(scope),
    modelProfileId,
  );
  if (existing === null) {
    throw new ModelProfileNotFoundError(modelProfileId);
  }
  if (existing.status === status) {
    return existing;
  }
  const updated = existing.withLifecycle(status, deps.clock.now());
  await deps.modelProfiles.saveModelProfile(updated);
  await recordModelResourceAudit(deps, scope, {
    eventType:
      status === "ARCHIVED"
        ? SECURITY_AUDIT_EVENT_TYPES.MODEL_PROFILE_ARCHIVED
        : SECURITY_AUDIT_EVENT_TYPES.MODEL_PROFILE_RESTORED,
    resourceKind: "model_profile",
    resourceId: updated.id,
    name: updated.name,
    action: status === "ARCHIVED" ? "archive" : "restore",
  });
  return updated;
}

async function recordModelResourceAudit(
  deps: ModelProfileApplicationDependencies,
  scope: ControlPlaneScope,
  input: {
    readonly eventType: (typeof SECURITY_AUDIT_EVENT_TYPES)[keyof typeof SECURITY_AUDIT_EVENT_TYPES];
    readonly resourceKind: "model_profile" | "model_provider_connection";
    readonly resourceId: string;
    readonly name: string;
    readonly action: string;
  },
): Promise<void> {
  if (deps.securityAuditEvents === undefined) {
    return;
  }
  await deps.securityAuditEvents.append(
    buildModelResourceAuditEvent({
      id: deps.ids.createId() as SecurityAuditEventId,
      eventType: input.eventType,
      occurredAt: deps.clock.now(),
      scope,
      resourceKind: input.resourceKind,
      resourceId: input.resourceId,
      name: input.name,
      action: input.action,
    }),
  );
}

export class AppendModelProfileVersion {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: AppendModelProfileVersionCommand,
  ): Promise<ModelProfileVersion> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      MODEL_PROFILE_RESOURCE,
    );
    const profile =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        command.modelProfileId,
      );
    if (profile === null) {
      throw new ModelProfileNotFoundError(command.modelProfileId);
    }

    if (profile.status === "ARCHIVED") {
      throw new ModelResourceArchivedError(
        "Archived models cannot receive a new configuration.",
      );
    }

    if (command.modelProviderConnectionVersionId !== undefined) {
      await assertModelProviderConnectionVersionBinding({
        connections: this.deps.modelProviderConnections,
        workspaceId: profile.workspaceId,
        provider: command.provider,
        connectionVersionId: command.modelProviderConnectionVersionId,
      });
    }

    return this.deps.modelProfiles.appendModelProfileVersion({
      id: this.deps.ids.createId() as ModelProfileVersionId,
      modelProfileId: command.modelProfileId,
      provider: command.provider,
      model: command.model,
      modelProviderConnectionVersionId:
        command.modelProviderConnectionVersionId,
      pricing: command.pricing,
      createdAt: this.deps.clock.now(),
    });
  }
}

async function assertModelProviderConnectionVersionBinding(input: {
  readonly connections: ModelProviderConnectionRepository | undefined;
  readonly workspaceId: WorkspaceId;
  readonly provider: ModelProvider;
  readonly connectionVersionId: ModelProviderConnectionVersionId;
}): Promise<void> {
  if (input.connections === undefined) {
    throw new ModelProviderConnectionBindingError(
      "Model provider connections are not configured.",
    );
  }

  const version = await input.connections.findConnectionVersionById(
    input.connectionVersionId,
  );
  if (version === null) {
    throw new ModelProviderConnectionVersionNotFoundError(
      input.connectionVersionId,
    );
  }

  const connection = await input.connections.findConnectionByWorkspaceAndId(
    input.workspaceId,
    version.connectionId,
  );
  if (connection === null) {
    throw new ModelProviderConnectionNotFoundError(version.connectionId);
  }

  if (connection.provider !== input.provider) {
    throw new ModelProviderConnectionBindingError(
      "ModelProfileVersion provider must match the bound provider connection.",
    );
  }

  if (connection.status === "ARCHIVED") {
    throw new ModelResourceArchivedError(
      "Archived provider connections cannot be selected for a new configuration.",
    );
  }
}

export class GetModelProfileVersion {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: GetModelProfileVersionCommand,
  ): Promise<ModelProfileVersion> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    const profile =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        command.modelProfileId,
      );
    if (profile === null) {
      throw new ModelProfileNotFoundError(command.modelProfileId);
    }

    const version = await this.deps.modelProfiles.findModelProfileVersionById(
      command.modelProfileVersionId,
    );
    if (version === null || version.modelProfileId !== command.modelProfileId) {
      throw new ModelProfileVersionNotFoundError(command.modelProfileVersionId);
    }

    return version;
  }
}

export class ListModelProfileVersions {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<ModelProfileVersion[]> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    const profile =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        modelProfileId,
      );
    if (profile === null) {
      throw new ModelProfileNotFoundError(modelProfileId);
    }

    return this.deps.modelProfiles.listModelProfileVersions(modelProfileId);
  }
}

export interface ModelProfileVersionVerificationView {
  readonly modelProfileVersionId: ModelProfileVersionId;
  readonly outcome: "TESTING" | "READY" | "FAILED";
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics:
    { readonly summary?: string; readonly providerCode?: string } | undefined;
  readonly bindingConnectionVersionId: string;
  readonly bindingCredentialVersionId: string | undefined;
  readonly appliesToCurrentBinding: boolean;
  readonly credentialUsable: boolean;
}

export class ListModelProfileVersionVerifications {
  constructor(private readonly deps: ModelProfileApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    modelProfileId: ModelProfileId,
  ): Promise<readonly ModelProfileVersionVerificationView[]> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      MODEL_PROFILE_RESOURCE,
    );
    if (this.deps.connectivityVerifications === undefined) {
      return [];
    }
    const profile =
      await this.deps.modelProfiles.findModelProfileByWorkspaceAndId(
        controlPlaneWorkspaceId(scope),
        modelProfileId,
      );
    if (profile === null) {
      throw new ModelProfileNotFoundError(modelProfileId);
    }
    const versions =
      await this.deps.modelProfiles.listModelProfileVersions(modelProfileId);
    const records =
      await this.deps.connectivityVerifications.listModelProfileVersionVerifications(
        versions.map((version) => version.id),
      );
    const recordsById = new Map(
      records.map((record) => [record.modelProfileVersionId, record]),
    );

    const workspaceId = controlPlaneWorkspaceId(scope);
    const now = this.deps.clock.now();
    const credentialBindings: Array<{
      readonly credentialId: string;
      readonly credentialVersionId: string;
    }> = [];
    const connectionVersionCache = new Map<
      string,
      Awaited<
        ReturnType<
          ModelProviderConnectionRepository["findConnectionVersionById"]
        >
      >
    >();
    for (const version of versions) {
      const connectionVersionId =
        version.modelProviderConnectionVersionId?.trim() ?? "";
      if (connectionVersionId.length === 0) {
        continue;
      }
      let connectionVersion = connectionVersionCache.get(connectionVersionId);
      if (
        connectionVersion === undefined &&
        this.deps.modelProviderConnections !== undefined
      ) {
        connectionVersion =
          await this.deps.modelProviderConnections.findConnectionVersionById(
            connectionVersionId as ModelProviderConnectionVersionId,
          );
        connectionVersionCache.set(connectionVersionId, connectionVersion);
      }
      const credentialRef = connectionVersion?.credentialRef;
      if (
        credentialRef !== undefined &&
        isManagedSecretReference(credentialRef) &&
        credentialRef.credentialId !== undefined &&
        credentialRef.credentialVersionId !== undefined
      ) {
        credentialBindings.push({
          credentialId: credentialRef.credentialId,
          credentialVersionId: credentialRef.credentialVersionId,
        });
      }
    }
    for (const record of records) {
      if (record.bindingCredentialVersionId === undefined) {
        continue;
      }
      const profileVersion = versions.find(
        (version) => version.id === record.modelProfileVersionId,
      );
      const boundConnectionVersionId =
        profileVersion?.modelProviderConnectionVersionId?.trim() ?? "";
      const connectionVersion =
        boundConnectionVersionId.length > 0
          ? connectionVersionCache.get(boundConnectionVersionId)
          : undefined;
      const credentialRef = connectionVersion?.credentialRef;
      if (
        credentialRef !== undefined &&
        isManagedSecretReference(credentialRef) &&
        credentialRef.credentialId !== undefined
      ) {
        credentialBindings.push({
          credentialId: credentialRef.credentialId,
          credentialVersionId: record.bindingCredentialVersionId,
        });
      }
    }
    const credentialLookup = await createManagedCredentialVersionLookup({
      workspaceId,
      managedCredentials: this.deps.managedCredentials,
      bindings: credentialBindings.filter(
        (b) => b.credentialId.length > 0 && b.credentialVersionId.length > 0,
      ),
    });
    const views: ModelProfileVersionVerificationView[] = [];
    for (const version of versions) {
      const record = recordsById.get(version.id);
      if (record === undefined) {
        continue;
      }
      const normalized = applyNormalizedVerification(record, now);
      const connectionVersionId =
        version.modelProviderConnectionVersionId?.trim() ?? "";
      let credentialVersionId: string | undefined;
      let managedCredentialId: string | undefined;
      if (connectionVersionId.length > 0) {
        const connectionVersion =
          connectionVersionCache.get(connectionVersionId) ??
          (this.deps.modelProviderConnections === undefined
            ? undefined
            : await this.deps.modelProviderConnections.findConnectionVersionById(
                connectionVersionId as ModelProviderConnectionVersionId,
              ));
        if (connectionVersion !== undefined) {
          connectionVersionCache.set(connectionVersionId, connectionVersion);
        }
        const credentialRef = connectionVersion?.credentialRef;
        if (
          credentialRef !== undefined &&
          isManagedSecretReference(credentialRef)
        ) {
          credentialVersionId = credentialRef.credentialVersionId;
          managedCredentialId = credentialRef.credentialId;
        }
      }
      const binding = {
        connectionVersionId:
          connectionVersionId.length > 0
            ? (connectionVersionId as ModelProviderConnectionVersionId)
            : record.bindingConnectionVersionId,
        credentialVersionId,
      };
      const outcome = normalizeConnectivityVerificationOutcome({
        outcome: normalized.outcome,
        checkedAt: normalized.checkedAt,
        now,
      });
      const failureCode =
        normalized.failureCode ??
        (outcome === "FAILED" && record.outcome === "TESTING"
          ? staleConnectivityFailureCode(record.outcome, record.checkedAt, now)
          : undefined);
      const credentialUsable = await resolveProfileVersionCredentialUsable({
        workspaceId,
        credentialId: managedCredentialId,
        credentialVersionId:
          credentialVersionId ?? record.bindingCredentialVersionId,
        managedCredentials: this.deps.managedCredentials,
        credentialLookup,
      });
      views.push({
        modelProfileVersionId: version.id,
        outcome,
        checkedAt: normalized.checkedAt,
        lastSuccessAt: normalized.lastSuccessAt,
        failureCode,
        diagnostics: toPublicModelConnectivityVerificationDiagnostics(
          normalized.diagnostics,
        ),
        bindingConnectionVersionId: record.bindingConnectionVersionId,
        bindingCredentialVersionId: record.bindingCredentialVersionId,
        appliesToCurrentBinding: verificationBindingMatches(record, binding),
        credentialUsable,
      });
    }
    return views;
  }
}

export interface ModelProfileApplication {
  readonly createModelProfile: CreateModelProfile;
  readonly getModelProfile: GetModelProfile;
  readonly listModelProfiles: ListModelProfiles;
  readonly updateModelProfileMetadata: UpdateModelProfileMetadata;
  readonly archiveModelProfile: ArchiveModelProfile;
  readonly restoreModelProfile: RestoreModelProfile;
  readonly deleteModelProfile: DeleteModelProfile;
  readonly inspectModelProfileDependencies: InspectModelProfileDependencies;
  readonly summarizeModelResourceUsage: SummarizeModelResourceUsage;
  readonly appendModelProfileVersion: AppendModelProfileVersion;
  readonly getModelProfileVersion: GetModelProfileVersion;
  readonly listModelProfileVersions: ListModelProfileVersions;
  readonly listModelProfileVersionVerifications: ListModelProfileVersionVerifications;
}

export function createModelProfileApplication(
  deps: ModelProfileApplicationDependencies,
): ModelProfileApplication {
  return {
    createModelProfile: new CreateModelProfile(deps),
    getModelProfile: new GetModelProfile(deps),
    listModelProfiles: new ListModelProfiles(deps),
    updateModelProfileMetadata: new UpdateModelProfileMetadata(deps),
    archiveModelProfile: new ArchiveModelProfile(deps),
    restoreModelProfile: new RestoreModelProfile(deps),
    deleteModelProfile: new DeleteModelProfile(deps),
    inspectModelProfileDependencies: new InspectModelProfileDependencies(deps),
    summarizeModelResourceUsage: new SummarizeModelResourceUsage(deps),
    appendModelProfileVersion: new AppendModelProfileVersion(deps),
    getModelProfileVersion: new GetModelProfileVersion(deps),
    listModelProfileVersions: new ListModelProfileVersions(deps),
    listModelProfileVersionVerifications:
      new ListModelProfileVersionVerifications(deps),
  };
}
