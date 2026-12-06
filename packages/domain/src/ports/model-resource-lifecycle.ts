import type {
  ModelProfileId,
  ModelProviderConnectionId,
  WorkspaceId,
} from "@osva-ai/contracts";

import type { SecurityAuditEvent } from "../security-audit-event.js";
import type {
  ModelResourceDependencyReport,
  ModelResourceUsageSummary,
} from "../model-resource-dependency.js";

export interface DeleteModelProfileInput {
  readonly workspaceId: WorkspaceId;
  readonly modelProfileId: ModelProfileId;
  readonly name: string;
  readonly auditEvent?: SecurityAuditEvent;
}

export interface DeleteModelProviderConnectionInput {
  readonly workspaceId: WorkspaceId;
  readonly connectionId: ModelProviderConnectionId;
  readonly name: string;
  readonly auditEvent?: SecurityAuditEvent;
}

export interface ModelResourceLifecycle {
  summarize(workspaceId: WorkspaceId): Promise<ModelResourceUsageSummary>;
  inspectModelProfile(
    workspaceId: WorkspaceId,
    modelProfileId: ModelProfileId,
  ): Promise<ModelResourceDependencyReport>;
  inspectConnection(
    workspaceId: WorkspaceId,
    connectionId: ModelProviderConnectionId,
  ): Promise<ModelResourceDependencyReport>;
  deleteModelProfile(input: DeleteModelProfileInput): Promise<void>;
  deleteConnection(input: DeleteModelProviderConnectionInput): Promise<void>;
}
