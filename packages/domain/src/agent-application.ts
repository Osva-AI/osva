import type {
  AgentId,
  AgentManifestV1,
  AgentVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { AUTHORIZATION_ACTIONS } from "@osva-ai/contracts";

import { Agent } from "./agent.js";
import type { AgentVersion } from "./agent-version.js";
import {
  AgentNotFoundError,
  AgentVersionNotFoundError,
  InvalidKnowledgeBindingError,
  InvalidMemoryBindingError,
  InvalidModelBindingError,
  ModelResourceArchivedError,
  InvalidToolBindingError,
  WorkspaceNotFoundError,
} from "./errors.js";
import { knowledgeIndexBindingsFromManifest } from "./knowledge-index-bindings.js";
import { memoryNamespaceBindingsFromManifest } from "./memory-bindings.js";
import { modelProfileVersionBindingsFromManifest } from "./model-bindings.js";
import { toolVersionBindingsFromManifest } from "./tool-bindings.js";
import type { AgentRepository } from "./ports/agent-repository.js";
import type { KnowledgeRepository } from "./ports/knowledge-repository.js";
import type { MemoryNamespaceRepository } from "./ports/memory-namespace-repository.js";
import type { ModelProfileRepository } from "./ports/model-profile-repository.js";
import type { ToolRepository } from "./ports/tool-repository.js";
import type { WorkspaceRepository } from "./ports/workspace-repository.js";
import {
  controlPlaneWorkspaceId,
  requireControlPlaneAuthorization,
  type ControlPlaneScope,
} from "./control-plane.js";
import { CONTROL_PLANE_RESOURCE_KINDS } from "./control-plane-resource-kinds.js";
import { assertValidAgentManifest } from "./agent-manifest-validation.js";

const AGENT_RESOURCE = { kind: CONTROL_PLANE_RESOURCE_KINDS.agent };

export interface AgentApplicationClock {
  now(): Date;
}

export interface AgentApplicationIds {
  createId(): string;
}

export interface AgentApplicationDependencies {
  readonly agents: AgentRepository;
  readonly workspaces: WorkspaceRepository;
  readonly modelProfiles: ModelProfileRepository;
  readonly tools: ToolRepository;
  readonly memoryNamespaces: MemoryNamespaceRepository;
  readonly knowledge: KnowledgeRepository;
  readonly clock: AgentApplicationClock;
  readonly ids: AgentApplicationIds;
}

export interface CreateAgentCommand {
  readonly workspaceId: WorkspaceId;
  readonly key: string;
  readonly name: string;
}

export interface UpdateAgentMetadataCommand {
  readonly agentId: AgentId;
  readonly name: string;
}

export interface AppendAgentVersionCommand {
  readonly agentId: AgentId;
  readonly manifest: AgentManifestV1;
}

export interface GetAgentVersionCommand {
  readonly agentId: AgentId;
  readonly agentVersionId: AgentVersionId;
}

export class CreateAgent {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: CreateAgentCommand,
  ): Promise<Agent> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      AGENT_RESOURCE,
    );
    const workspaceId = controlPlaneWorkspaceId(scope);
    const workspace = await this.deps.workspaces.findById(workspaceId);
    if (workspace === null) {
      throw new WorkspaceNotFoundError(workspaceId);
    }

    const agent = Agent.create({
      id: this.deps.ids.createId() as AgentId,
      workspaceId,
      key: command.key,
      name: command.name,
      createdAt: this.deps.clock.now(),
    });

    await this.deps.agents.saveAgent(agent);
    return agent;
  }
}

export class GetAgent {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(scope: ControlPlaneScope, agentId: AgentId): Promise<Agent> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      AGENT_RESOURCE,
    );
    const agent = await this.deps.agents.findAgentByWorkspaceAndId(
      controlPlaneWorkspaceId(scope),
      agentId,
    );
    if (agent === null) {
      throw new AgentNotFoundError(agentId);
    }

    return agent;
  }
}

export class ListAgents {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(scope: ControlPlaneScope): Promise<Agent[]> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      AGENT_RESOURCE,
    );
    return this.deps.agents.listAgentsByWorkspaceId(
      controlPlaneWorkspaceId(scope),
    );
  }
}

export class UpdateAgentMetadata {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: UpdateAgentMetadataCommand,
  ): Promise<Agent> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      AGENT_RESOURCE,
    );
    const workspaceId = controlPlaneWorkspaceId(scope);
    const existing = await this.deps.agents.findAgentByWorkspaceAndId(
      workspaceId,
      command.agentId,
    );
    if (existing === null) {
      throw new AgentNotFoundError(command.agentId);
    }

    const updated = await this.deps.agents.updateAgentMetadata(
      command.agentId,
      {
        name: command.name,
      },
    );
    if (updated === null) {
      throw new AgentNotFoundError(command.agentId);
    }

    return updated;
  }
}

export class AppendAgentVersion {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: AppendAgentVersionCommand,
  ): Promise<AgentVersion> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.WRITE,
      AGENT_RESOURCE,
    );
    const agent = await this.deps.agents.findAgentByWorkspaceAndId(
      controlPlaneWorkspaceId(scope),
      command.agentId,
    );
    if (agent === null) {
      throw new AgentNotFoundError(command.agentId);
    }

    assertValidAgentManifest(command.manifest);

    await assertModelBindings(
      this.deps.modelProfiles,
      agent.workspaceId,
      command.manifest,
    );
    await assertToolBindings(
      this.deps.tools,
      agent.workspaceId,
      command.manifest,
    );
    await assertMemoryBindings(
      this.deps.memoryNamespaces,
      agent.workspaceId,
      command.manifest,
    );
    await assertKnowledgeBindings(
      this.deps.knowledge,
      agent.workspaceId,
      command.manifest,
    );

    return this.deps.agents.appendAgentVersion({
      id: this.deps.ids.createId() as AgentVersionId,
      agentId: command.agentId,
      manifest: command.manifest,
      createdAt: this.deps.clock.now(),
    });
  }
}

export class GetAgentVersion {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    command: GetAgentVersionCommand,
  ): Promise<AgentVersion> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      AGENT_RESOURCE,
    );
    const agent = await this.deps.agents.findAgentByWorkspaceAndId(
      controlPlaneWorkspaceId(scope),
      command.agentId,
    );
    if (agent === null) {
      throw new AgentNotFoundError(command.agentId);
    }

    const version = await this.deps.agents.findAgentVersionById(
      command.agentVersionId,
    );
    if (version === null || version.agentId !== command.agentId) {
      throw new AgentVersionNotFoundError(command.agentVersionId);
    }

    return version;
  }
}

export class ListAgentVersions {
  constructor(private readonly deps: AgentApplicationDependencies) {}

  async execute(
    scope: ControlPlaneScope,
    agentId: AgentId,
  ): Promise<AgentVersion[]> {
    requireControlPlaneAuthorization(
      scope,
      AUTHORIZATION_ACTIONS.READ,
      AGENT_RESOURCE,
    );
    const agent = await this.deps.agents.findAgentByWorkspaceAndId(
      controlPlaneWorkspaceId(scope),
      agentId,
    );
    if (agent === null) {
      throw new AgentNotFoundError(agentId);
    }

    return this.deps.agents.listAgentVersions(agentId);
  }
}

export interface AgentApplication {
  readonly createAgent: CreateAgent;
  readonly getAgent: GetAgent;
  readonly listAgents: ListAgents;
  readonly updateAgentMetadata: UpdateAgentMetadata;
  readonly appendAgentVersion: AppendAgentVersion;
  readonly getAgentVersion: GetAgentVersion;
  readonly listAgentVersions: ListAgentVersions;
}

export function createAgentApplication(
  deps: AgentApplicationDependencies,
): AgentApplication {
  return {
    createAgent: new CreateAgent(deps),
    getAgent: new GetAgent(deps),
    listAgents: new ListAgents(deps),
    updateAgentMetadata: new UpdateAgentMetadata(deps),
    appendAgentVersion: new AppendAgentVersion(deps),
    getAgentVersion: new GetAgentVersion(deps),
    listAgentVersions: new ListAgentVersions(deps),
  };
}

async function assertModelBindings(
  modelProfiles: ModelProfileRepository,
  workspaceId: WorkspaceId,
  manifest: AgentManifestV1,
): Promise<void> {
  const bindings = modelProfileVersionBindingsFromManifest(manifest);
  for (const [name, modelProfileVersionId] of Object.entries(bindings)) {
    const version = await modelProfiles.findModelProfileVersionById(
      modelProfileVersionId,
    );
    if (version === null) {
      throw new InvalidModelBindingError(
        `Model binding '${name}' references unknown ModelProfileVersion '${modelProfileVersionId}'.`,
      );
    }

    const profile = await modelProfiles.findModelProfileById(
      version.modelProfileId,
    );
    if (profile === null || profile.workspaceId !== workspaceId) {
      throw new InvalidModelBindingError(
        `Model binding '${name}' does not belong to workspace '${workspaceId}'.`,
      );
    }

    if (profile.status === "ARCHIVED") {
      throw new ModelResourceArchivedError(
        "Archived models cannot be selected for a new configuration.",
      );
    }
  }
}

async function assertToolBindings(
  tools: ToolRepository,
  workspaceId: WorkspaceId,
  manifest: AgentManifestV1,
): Promise<void> {
  const bindings = toolVersionBindingsFromManifest(manifest);
  for (const [name, toolVersionId] of Object.entries(bindings)) {
    const version = await tools.findToolVersionById(toolVersionId);
    if (version === null) {
      throw new InvalidToolBindingError(
        `Tool binding '${name}' references unknown ToolVersion '${toolVersionId}'.`,
      );
    }

    const tool = await tools.findToolById(version.toolId);
    if (tool === null || tool.workspaceId !== workspaceId) {
      throw new InvalidToolBindingError(
        `Tool binding '${name}' does not belong to workspace '${workspaceId}'.`,
      );
    }
  }
}

async function assertKnowledgeBindings(
  knowledge: KnowledgeRepository,
  workspaceId: WorkspaceId,
  manifest: AgentManifestV1,
): Promise<void> {
  const bindings = knowledgeIndexBindingsFromManifest(manifest);
  for (const [name, indexIds] of Object.entries(bindings)) {
    for (const knowledgeIndexId of indexIds) {
      const index = await knowledge.findIndexById(knowledgeIndexId);
      if (index === null) {
        throw new InvalidKnowledgeBindingError(
          `Knowledge binding '${name}' references unknown KnowledgeIndex '${knowledgeIndexId}'.`,
        );
      }

      if (index.workspaceId !== workspaceId) {
        throw new InvalidKnowledgeBindingError(
          `Knowledge binding '${name}' does not belong to workspace '${workspaceId}'.`,
        );
      }

      if (index.status !== "READY") {
        throw new InvalidKnowledgeBindingError(
          `Knowledge binding '${name}' references KnowledgeIndex '${knowledgeIndexId}' that is not READY.`,
        );
      }
    }
  }
}

async function assertMemoryBindings(
  memoryNamespaces: MemoryNamespaceRepository,
  workspaceId: WorkspaceId,
  manifest: AgentManifestV1,
): Promise<void> {
  const bindings = memoryNamespaceBindingsFromManifest(manifest);
  for (const [name, binding] of Object.entries(bindings)) {
    const namespace = await memoryNamespaces.findNamespaceById(
      binding.namespaceId,
    );
    if (namespace === null) {
      throw new InvalidMemoryBindingError(
        `Memory binding '${name}' references unknown MemoryNamespace '${binding.namespaceId}'.`,
      );
    }

    if (namespace.workspaceId !== workspaceId) {
      throw new InvalidMemoryBindingError(
        `Memory binding '${name}' does not belong to workspace '${workspaceId}'.`,
      );
    }
  }
}
