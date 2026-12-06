import type {
  AgentId,
  AgentVersionId,
  ApprovalRequestId,
  ArtifactId,
  AssignmentId,
  ConnectorId,
  ConnectorVersionId,
  EvaluationRunId,
  EvaluationSuiteId,
  EvaluationSuiteVersionId,
  GoalId,
  RunAttemptId,
  RunId,
  RunStepId,
  ToolId,
  ToolVersionId,
  WorkflowId,
  WorkflowRunId,
  WorkflowVersionId,
  KnowledgeIndexId,
  KnowledgeSourceId,
  MemoryNamespaceId,
  OfficeWorkerId,
  RoleId,
  TeamId,
} from "@osva-ai/contracts";
import { OsvaHttpClient } from "@osva-ai/sdk";

import type { ConsoleConfig } from "./config.js";
import type { ConsoleUpstreamResponse } from "./upstream-response.js";

export interface ConsoleArtifactContent {
  readonly status: number;
  readonly headers: Headers;
  readonly body: ReadableStream<Uint8Array> | null;
  readonly requestId?: string;
}

export interface ConsoleOsvaClient {
  listRuns(params: {
    readonly agentId?: string;
    readonly agentVersionId?: string;
    readonly status?: string;
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  getRun(runId: RunId): Promise<ConsoleUpstreamResponse<unknown>>;
  listAttempts(runId: RunId): Promise<ConsoleUpstreamResponse<unknown>>;
  getAttempt(
    runId: RunId,
    runAttemptId: RunAttemptId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listAllSteps(
    runId: RunId,
    runAttemptId: RunAttemptId,
  ): Promise<ConsoleUpstreamResponse<{ steps: unknown[] }>>;
  getStep(
    runId: RunId,
    runAttemptId: RunAttemptId,
    runStepId: RunStepId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getUsage(
    runId: RunId,
    runAttemptId: RunAttemptId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listArtifacts(query: {
    readonly runId?: RunId;
    readonly runAttemptId?: RunAttemptId;
    readonly limit?: string;
    readonly cursor?: string;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  getArtifact(
    artifactId: ArtifactId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  /**
   * Streams artifact bytes from the control plane.
   *
   * Uses `OsvaHttpClient.download()`, which returns the upstream body stream
   * without buffering. The SDK default 30s timeout applies only to waiting
   * for response headers, then is cleared. Transfer idle time is enforced
   * by the Console stream helper (`ARTIFACT_CONTENT_IDLE_TIMEOUT_MS`).
   */
  downloadArtifact(artifactId: ArtifactId): Promise<ConsoleArtifactContent>;
  streamRunLive(
    runId: RunId,
    clientAbort: AbortSignal,
  ): Promise<ConsoleArtifactContent>;
  listAgents(): Promise<ConsoleUpstreamResponse<unknown>>;
  getAgent(agentId: AgentId): Promise<ConsoleUpstreamResponse<unknown>>;
  createAgent(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listAgentVersions(
    agentId: AgentId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getAgentVersion(
    agentId: AgentId,
    agentVersionId: AgentVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createAgentVersion(
    agentId: AgentId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listModelProfiles(): Promise<ConsoleUpstreamResponse<unknown>>;
  createModelProfile(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listModelProfileVersions(
    modelProfileId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  appendModelProfileVersion(
    modelProfileId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  updateModelProfile(
    modelProfileId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  archiveModelProfile(
    modelProfileId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  restoreModelProfile(
    modelProfileId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  deleteModelProfile(
    modelProfileId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getModelProfileDependencies(
    modelProfileId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getModelResourceUsage(): Promise<ConsoleUpstreamResponse<unknown>>;
  listInferenceBudgetPolicies(): Promise<ConsoleUpstreamResponse<unknown>>;
  createInferenceBudgetPolicy(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listInferenceBudgetPolicyVersions(
    policyId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  appendInferenceBudgetPolicyVersion(
    policyId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getInferenceBudgetPolicyVersion(
    policyVersionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getWorkspaceInferenceBudgetConfiguration(): Promise<
    ConsoleUpstreamResponse<unknown>
  >;
  getWorkspaceInferenceBudgetActivation(): Promise<
    ConsoleUpstreamResponse<unknown>
  >;
  activateWorkspaceInferenceBudget(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  disableWorkspaceInferenceBudget(): Promise<ConsoleUpstreamResponse<unknown>>;
  getInferenceBudgetPeriodUsage(
    periodKey?: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listModelProviderConnections(): Promise<ConsoleUpstreamResponse<unknown>>;
  listModelProviderConnectionVersions(
    connectionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createModelProviderConnection(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  appendModelProviderConnectionVersion(
    connectionId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  testModelProviderConnectionVersion(
    connectionId: string,
    connectionVersionId: string,
    body?: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listProviderModels(
    connectionId: string,
    connectionVersionId: string,
    refresh?: boolean,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  updateModelProviderConnection(
    connectionId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  archiveModelProviderConnection(
    connectionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  restoreModelProviderConnection(
    connectionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  deleteModelProviderConnection(
    connectionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getModelProviderConnectionDependencies(
    connectionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listManagedCredentials(): Promise<ConsoleUpstreamResponse<unknown>>;
  getManagedCredential(
    credentialId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createManagedCredential(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  rotateManagedCredential(
    credentialId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  disableManagedCredential(
    credentialId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  revokeManagedCredential(
    credentialId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  revokeManagedCredentialVersion(
    credentialId: string,
    credentialVersionId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  enableManagedCredential(
    credentialId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listTools(): Promise<ConsoleUpstreamResponse<unknown>>;
  getTool(toolId: ToolId): Promise<ConsoleUpstreamResponse<unknown>>;
  listToolVersions(toolId: ToolId): Promise<ConsoleUpstreamResponse<unknown>>;
  getToolVersion(
    toolId: ToolId,
    toolVersionId: ToolVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listConnectors(): Promise<ConsoleUpstreamResponse<unknown>>;
  getConnector(
    connectorId: ConnectorId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createConnector(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  updateConnector(
    connectorId: ConnectorId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listConnectorVersions(
    connectorId: ConnectorId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  appendConnectorVersion(
    connectorId: ConnectorId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getConnectorVersion(
    connectorId: ConnectorId,
    connectorVersionId: ConnectorVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  discoverConnectorTools(
    connectorId: ConnectorId,
    connectorVersionId: ConnectorVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  importMcpTools(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  createRun(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listWorkflows(): Promise<ConsoleUpstreamResponse<unknown>>;
  createWorkflow(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  getWorkflow(
    workflowId: WorkflowId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  appendWorkflowVersion(
    workflowId: WorkflowId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listWorkflowVersions(
    workflowId: WorkflowId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getWorkflowVersion(
    workflowId: WorkflowId,
    workflowVersionId: WorkflowVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listWorkflowRuns(params: {
    readonly workflowId?: string;
    readonly workflowVersionId?: string;
    readonly status?: string;
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  getWorkflowRun(
    workflowRunId: WorkflowRunId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createWorkflowRun(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  getApprovalRequest(
    approvalRequestId: ApprovalRequestId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  decideApprovalRequest(
    approvalRequestId: ApprovalRequestId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  ingestWorkflowEvent(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listKnowledgeSources(params: {
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  createKnowledgeSource(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getKnowledgeSource(
    knowledgeSourceId: KnowledgeSourceId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listKnowledgeIndexes(
    knowledgeSourceId: KnowledgeSourceId,
    params: { readonly limit?: number; readonly cursor?: string },
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createKnowledgeIndex(
    knowledgeSourceId: KnowledgeSourceId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getKnowledgeIndex(
    knowledgeIndexId: KnowledgeIndexId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  retryKnowledgeIndex(
    knowledgeIndexId: KnowledgeIndexId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  retrieveKnowledge(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listMemoryNamespaces(): Promise<ConsoleUpstreamResponse<unknown>>;
  createMemoryNamespace(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getMemoryNamespace(
    namespaceId: MemoryNamespaceId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listMemoryRecords(
    namespaceId: MemoryNamespaceId,
    params: {
      readonly prefix?: string;
      readonly limit?: number;
      readonly cursor?: string;
    },
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listEvaluationSuites(): Promise<ConsoleUpstreamResponse<unknown>>;
  createEvaluationSuite(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getEvaluationSuite(
    evaluationSuiteId: EvaluationSuiteId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listEvaluationSuiteVersions(
    evaluationSuiteId: EvaluationSuiteId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createEvaluationSuiteVersion(
    evaluationSuiteId: EvaluationSuiteId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getEvaluationSuiteVersion(
    evaluationSuiteId: EvaluationSuiteId,
    evaluationSuiteVersionId: EvaluationSuiteVersionId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listEvaluationRuns(params: {
    readonly evaluationSuiteId?: string;
    readonly evaluationSuiteVersionId?: string;
    readonly agentVersionId?: string;
    readonly status?: string;
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  getEvaluationRun(
    evaluationRunId: EvaluationRunId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createEvaluationRun(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  listEvaluationCaseResults(
    evaluationRunId: EvaluationRunId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  generateBuilderProposal(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  refineBuilderProposal(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  validateBuilderProposal(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  prepareBuilderPublication(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  publishBuilderProposal(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  getBuilderPublicationReceipt(
    publicationId: string,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listApiKeys(): Promise<ConsoleUpstreamResponse<unknown>>;
  createApiKey(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  revokeApiKey(apiKeyId: string): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeWorkers(): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeWorker(
    officeWorkerId: OfficeWorkerId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeWorker(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeWorker(
    officeWorkerId: OfficeWorkerId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeRoles(): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeRole(roleId: RoleId): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeRole(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeRole(
    roleId: RoleId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeTeams(): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeTeam(teamId: TeamId): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeTeam(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeTeam(
    teamId: TeamId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listTeamMemberships(
    teamId: TeamId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  addTeamMembership(
    teamId: TeamId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeGoals(): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeGoal(goalId: GoalId): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeGoal(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeGoal(
    goalId: GoalId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeAssignments(): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeAssignment(
    assignmentId: AssignmentId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeAssignment(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeAssignment(
    assignmentId: AssignmentId,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  launchOfficeAssignment(
    assignmentId: AssignmentId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  cancelOfficeAssignment(
    assignmentId: AssignmentId,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeThreads(query?: {
    readonly cursor?: string;
    readonly limit?: number;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  createOfficeThread(body: unknown): Promise<ConsoleUpstreamResponse<unknown>>;
  getOfficeThread(threadId: string): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeThreadMessages(
    threadId: string,
    query?: { readonly cursor?: string; readonly limit?: number },
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  postOfficeThreadMessage(
    threadId: string,
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
  listOfficeInbox(query?: {
    readonly cursor?: string;
    readonly limit?: number;
  }): Promise<ConsoleUpstreamResponse<unknown>>;
  updateOfficeInboxReadState(
    body: unknown,
  ): Promise<ConsoleUpstreamResponse<unknown>>;
}

function officeCollaborationQuerySuffix(query?: {
  readonly cursor?: string;
  readonly limit?: number;
}): string {
  const params = new URLSearchParams();
  if (query?.cursor !== undefined) {
    params.set("cursor", query.cursor);
  }
  if (query?.limit !== undefined) {
    params.set("limit", String(query.limit));
  }
  return params.size > 0 ? `?${params.toString()}` : "";
}

export function createConsoleOsvaClient(
  config: ConsoleConfig & { readonly osvaApiKey: string },
): ConsoleOsvaClient {
  const http = new OsvaHttpClient({
    baseUrl: config.osvaBaseUrl,
    apiKey: config.osvaApiKey,
  });

  return {
    listRuns: (params) =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/runs",
        query: {
          agentId: params.agentId,
          agentVersionId: params.agentVersionId,
          status: params.status,
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    getRun: (runId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/runs/${encodeURIComponent(runId)}`,
      }),
    listAttempts: (runId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/runs/${encodeURIComponent(runId)}/attempts`,
      }),
    getAttempt: (runId, runAttemptId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/runs/${encodeURIComponent(runId)}/attempts/${encodeURIComponent(runAttemptId)}`,
      }),
    listAllSteps: async (runId, runAttemptId) => {
      const steps: unknown[] = [];
      let cursor: string | undefined;
      let requestId: string | undefined;
      do {
        const page = await http.requestWithMeta<{
          steps: unknown[];
          nextCursor?: string;
        }>({
          method: "GET",
          path: `/v1/runs/${encodeURIComponent(runId)}/attempts/${encodeURIComponent(runAttemptId)}/steps`,
          query: {
            limit: "100",
            cursor,
          },
        });
        steps.push(...page.data.steps);
        cursor = page.data.nextCursor;
        requestId = page.requestId ?? requestId;
      } while (cursor !== undefined);
      return { data: { steps }, requestId };
    },
    getStep: (runId, runAttemptId, runStepId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/runs/${encodeURIComponent(runId)}/attempts/${encodeURIComponent(runAttemptId)}/steps/${encodeURIComponent(runStepId)}`,
      }),
    getUsage: (runId, runAttemptId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/runs/${encodeURIComponent(runId)}/attempts/${encodeURIComponent(runAttemptId)}/usage`,
      }),
    listArtifacts: (query) =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/artifacts",
        query: {
          runId: query.runId,
          runAttemptId: query.runAttemptId,
          limit: query.limit,
          cursor: query.cursor,
        },
      }),
    getArtifact: (artifactId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/artifacts/${encodeURIComponent(artifactId)}`,
      }),
    downloadArtifact: async (artifactId) => {
      const downloaded = await http.download({
        path: `/v1/artifacts/${encodeURIComponent(artifactId)}/content`,
      });
      const requestId = downloaded.headers.get("x-osva-request-id")?.trim();
      return {
        status: downloaded.status,
        headers: downloaded.headers,
        body: downloaded.body,
        requestId:
          requestId === undefined || requestId.length === 0
            ? undefined
            : requestId,
      };
    },
    streamRunLive: async (runId) => {
      const downloaded = await http.download({
        path: `/v1/runs/${encodeURIComponent(runId)}/stream`,
      });
      const requestId = downloaded.headers.get("x-osva-request-id")?.trim();
      return {
        status: downloaded.status,
        headers: downloaded.headers,
        body: downloaded.body,
        requestId:
          requestId === undefined || requestId.length === 0
            ? undefined
            : requestId,
      };
    },
    listAgents: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/agents",
      }),
    getAgent: (agentId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/agents/${encodeURIComponent(agentId)}`,
      }),
    createAgent: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/agents",
        body,
      }),
    listAgentVersions: (agentId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/agents/${encodeURIComponent(agentId)}/versions`,
      }),
    getAgentVersion: (agentId, agentVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/agents/${encodeURIComponent(agentId)}/versions/${encodeURIComponent(agentVersionId)}`,
      }),
    createAgentVersion: (agentId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/agents/${encodeURIComponent(agentId)}/versions`,
        body,
      }),
    listModelProfiles: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/model-profiles",
      }),
    createModelProfile: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/model-profiles",
        body,
      }),
    listModelProfileVersions: (modelProfileId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}/versions`,
      }),
    appendModelProfileVersion: (modelProfileId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}/versions`,
        body,
      }),
    updateModelProfile: (modelProfileId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}`,
        body,
      }),
    archiveModelProfile: (modelProfileId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}/archive`,
      }),
    restoreModelProfile: (modelProfileId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}/restore`,
      }),
    deleteModelProfile: (modelProfileId) =>
      http.requestWithMeta({
        method: "DELETE",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}`,
      }),
    getModelProfileDependencies: (modelProfileId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/model-profiles/${encodeURIComponent(modelProfileId)}/dependencies`,
      }),
    getModelResourceUsage: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/model-resource-dependencies",
      }),
    listInferenceBudgetPolicies: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/inference-budget-policies",
      }),
    createInferenceBudgetPolicy: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/inference-budget-policies",
        body,
      }),
    listInferenceBudgetPolicyVersions: (policyId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/inference-budget-policies/${encodeURIComponent(policyId)}/versions`,
      }),
    appendInferenceBudgetPolicyVersion: (policyId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/inference-budget-policies/${encodeURIComponent(policyId)}/versions`,
        body,
      }),
    getInferenceBudgetPolicyVersion: (policyVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/inference-budget-policy-versions/${encodeURIComponent(policyVersionId)}`,
      }),
    getWorkspaceInferenceBudgetConfiguration: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/workspace-inference-budget/configuration",
      }),
    getWorkspaceInferenceBudgetActivation: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/workspace-inference-budget/activation",
      }),
    activateWorkspaceInferenceBudget: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/workspace-inference-budget/activate",
        body,
      }),
    disableWorkspaceInferenceBudget: () =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/workspace-inference-budget/disable",
        body: {},
      }),
    getInferenceBudgetPeriodUsage: (periodKey) =>
      http.requestWithMeta({
        method: "GET",
        path:
          periodKey === undefined
            ? "/v1/workspace-inference-budget/period-usage"
            : `/v1/workspace-inference-budget/period-usage?periodKey=${encodeURIComponent(periodKey)}`,
      }),
    listModelProviderConnections: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/model-provider-connections",
      }),
    listModelProviderConnectionVersions: (connectionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
      }),
    createModelProviderConnection: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/model-provider-connections",
        body,
      }),
    appendModelProviderConnectionVersion: (connectionId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
        body,
      }),
    testModelProviderConnectionVersion: (
      connectionId,
      connectionVersionId,
      body,
    ) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        body,
      }),
    listProviderModels: (connectionId, connectionVersionId, refresh) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/models${refresh === true ? "?refresh=true" : ""}`,
      }),
    updateModelProviderConnection: (connectionId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}`,
        body,
      }),
    archiveModelProviderConnection: (connectionId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/archive`,
      }),
    restoreModelProviderConnection: (connectionId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/restore`,
      }),
    deleteModelProviderConnection: (connectionId) =>
      http.requestWithMeta({
        method: "DELETE",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}`,
      }),
    getModelProviderConnectionDependencies: (connectionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/model-provider-connections/${encodeURIComponent(connectionId)}/dependencies`,
      }),
    listManagedCredentials: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/managed-credentials",
      }),
    getManagedCredential: (credentialId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}`,
      }),
    createManagedCredential: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/managed-credentials",
        body,
      }),
    rotateManagedCredential: (credentialId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}/versions`,
        body,
      }),
    disableManagedCredential: (credentialId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}/disable`,
        body: {},
      }),
    revokeManagedCredential: (credentialId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}/revoke`,
        body: {},
      }),
    revokeManagedCredentialVersion: (credentialId, credentialVersionId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}/versions/${encodeURIComponent(credentialVersionId)}/revoke`,
        body: {},
      }),
    enableManagedCredential: (credentialId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/managed-credentials/${encodeURIComponent(credentialId)}/enable`,
        body: {},
      }),
    listTools: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/tools",
      }),
    getTool: (toolId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/tools/${encodeURIComponent(toolId)}`,
      }),
    listToolVersions: (toolId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/tools/${encodeURIComponent(toolId)}/versions`,
      }),
    getToolVersion: (toolId, toolVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/tools/${encodeURIComponent(toolId)}/versions/${encodeURIComponent(toolVersionId)}`,
      }),
    listConnectors: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/connectors",
      }),
    getConnector: (connectorId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}`,
      }),
    createConnector: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/connectors",
        body,
      }),
    updateConnector: (connectorId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}`,
        body,
      }),
    listConnectorVersions: (connectorId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}/versions`,
      }),
    appendConnectorVersion: (connectorId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}/versions`,
        body,
      }),
    getConnectorVersion: (connectorId, connectorVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}/versions/${encodeURIComponent(connectorVersionId)}`,
      }),
    discoverConnectorTools: (connectorId, connectorVersionId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/connectors/${encodeURIComponent(connectorId)}/versions/${encodeURIComponent(connectorVersionId)}/discover`,
      }),
    importMcpTools: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/connectors/import-mcp-tools",
        body,
      }),
    createRun: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/runs",
        body,
      }),
    listWorkflows: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/workflows",
      }),
    createWorkflow: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/workflows",
        body,
      }),
    getWorkflow: (workflowId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/workflows/${encodeURIComponent(workflowId)}`,
      }),
    appendWorkflowVersion: (workflowId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/workflows/${encodeURIComponent(workflowId)}/versions`,
        body,
      }),
    listWorkflowVersions: (workflowId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/workflows/${encodeURIComponent(workflowId)}/versions`,
      }),
    getWorkflowVersion: (workflowId, workflowVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(workflowVersionId)}`,
      }),
    listWorkflowRuns: (params) =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/workflow-runs",
        query: {
          workflowId: params.workflowId,
          workflowVersionId: params.workflowVersionId,
          status: params.status,
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    getWorkflowRun: (workflowRunId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/workflow-runs/${encodeURIComponent(workflowRunId)}`,
      }),
    createWorkflowRun: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/workflow-runs",
        body,
      }),
    getApprovalRequest: (approvalRequestId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/approval-requests/${encodeURIComponent(approvalRequestId)}`,
      }),
    decideApprovalRequest: (approvalRequestId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/approval-requests/${encodeURIComponent(approvalRequestId)}/decision`,
        body,
      }),
    ingestWorkflowEvent: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/workflow-events",
        body,
      }),
    listKnowledgeSources: (params) =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/knowledge-sources",
        query: {
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    createKnowledgeSource: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/knowledge-sources",
        body,
      }),
    getKnowledgeSource: (knowledgeSourceId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/knowledge-sources/${encodeURIComponent(knowledgeSourceId)}`,
      }),
    listKnowledgeIndexes: (knowledgeSourceId, params) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/knowledge-sources/${encodeURIComponent(knowledgeSourceId)}/indexes`,
        query: {
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    createKnowledgeIndex: (knowledgeSourceId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/knowledge-sources/${encodeURIComponent(knowledgeSourceId)}/indexes`,
        body,
      }),
    getKnowledgeIndex: (knowledgeIndexId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/knowledge-indexes/${encodeURIComponent(knowledgeIndexId)}`,
      }),
    retryKnowledgeIndex: (knowledgeIndexId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/knowledge-indexes/${encodeURIComponent(knowledgeIndexId)}/retry`,
        body: {},
      }),
    retrieveKnowledge: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/knowledge/retrieve",
        body,
      }),
    listMemoryNamespaces: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/memory/namespaces",
      }),
    createMemoryNamespace: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/memory/namespaces",
        body,
      }),
    getMemoryNamespace: (namespaceId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/memory/namespaces/${encodeURIComponent(namespaceId)}`,
      }),
    listMemoryRecords: (namespaceId, params) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/memory/namespaces/${encodeURIComponent(namespaceId)}/records`,
        query: {
          prefix: params.prefix,
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    listEvaluationSuites: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/evaluation-suites",
      }),
    createEvaluationSuite: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/evaluation-suites",
        body,
      }),
    getEvaluationSuite: (evaluationSuiteId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/evaluation-suites/${encodeURIComponent(evaluationSuiteId)}`,
      }),
    listEvaluationSuiteVersions: (evaluationSuiteId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/evaluation-suites/${encodeURIComponent(evaluationSuiteId)}/versions`,
      }),
    createEvaluationSuiteVersion: (evaluationSuiteId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/evaluation-suites/${encodeURIComponent(evaluationSuiteId)}/versions`,
        body,
      }),
    getEvaluationSuiteVersion: (evaluationSuiteId, evaluationSuiteVersionId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/evaluation-suites/${encodeURIComponent(evaluationSuiteId)}/versions/${encodeURIComponent(evaluationSuiteVersionId)}`,
      }),
    listEvaluationRuns: (params) =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/evaluation-runs",
        query: {
          evaluationSuiteId: params.evaluationSuiteId,
          evaluationSuiteVersionId: params.evaluationSuiteVersionId,
          agentVersionId: params.agentVersionId,
          status: params.status,
          limit: params.limit === undefined ? undefined : String(params.limit),
          cursor: params.cursor,
        },
      }),
    getEvaluationRun: (evaluationRunId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/evaluation-runs/${encodeURIComponent(evaluationRunId)}`,
      }),
    createEvaluationRun: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/evaluation-runs",
        body,
      }),
    listEvaluationCaseResults: (evaluationRunId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/evaluation-runs/${encodeURIComponent(evaluationRunId)}/case-results`,
      }),
    generateBuilderProposal: async (body) => {
      const out = await http.requestWithMeta({
        method: "POST",
        path: "/v1/builder/proposals/generate",
        body,
        timeoutMs: 160_000,
        acceptErrorStatuses: [422],
      });
      return {
        data: out.data,
        requestId: out.requestId,
        status: out.status,
      };
    },
    refineBuilderProposal: async (body) => {
      const out = await http.requestWithMeta({
        method: "POST",
        path: "/v1/builder/proposals/refine",
        body,
        timeoutMs: 160_000,
        acceptErrorStatuses: [422],
      });
      return {
        data: out.data,
        requestId: out.requestId,
        status: out.status,
      };
    },
    validateBuilderProposal: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/builder/proposals/validate",
        body,
      }),
    prepareBuilderPublication: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/builder/publications/prepare",
        body,
      }),
    publishBuilderProposal: async (body) => {
      const out = await http.requestWithMeta({
        method: "POST",
        path: "/v1/builder/publications",
        body,
        acceptErrorStatuses: [409, 422],
      });
      return {
        data: out.data,
        requestId: out.requestId,
        status: out.status,
      };
    },
    getBuilderPublicationReceipt: (publicationId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/builder/publications/${encodeURIComponent(publicationId)}`,
      }),
    listApiKeys: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/api-keys",
      }),
    createApiKey: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/api-keys",
        body,
      }),
    revokeApiKey: (apiKeyId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/api-keys/${encodeURIComponent(apiKeyId)}/revoke`,
      }),
    listOfficeWorkers: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/office/workers",
      }),
    getOfficeWorker: (officeWorkerId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/workers/${encodeURIComponent(officeWorkerId)}`,
      }),
    createOfficeWorker: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/workers",
        body,
      }),
    updateOfficeWorker: (officeWorkerId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/office/workers/${encodeURIComponent(officeWorkerId)}`,
        body,
      }),
    listOfficeRoles: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/office/roles",
      }),
    getOfficeRole: (roleId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/roles/${encodeURIComponent(roleId)}`,
      }),
    createOfficeRole: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/roles",
        body,
      }),
    updateOfficeRole: (roleId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/office/roles/${encodeURIComponent(roleId)}`,
        body,
      }),
    listOfficeTeams: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/office/teams",
      }),
    getOfficeTeam: (teamId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/teams/${encodeURIComponent(teamId)}`,
      }),
    createOfficeTeam: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/teams",
        body,
      }),
    updateOfficeTeam: (teamId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/office/teams/${encodeURIComponent(teamId)}`,
        body,
      }),
    listTeamMemberships: (teamId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/teams/${encodeURIComponent(teamId)}/memberships`,
      }),
    addTeamMembership: (teamId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/office/teams/${encodeURIComponent(teamId)}/memberships`,
        body,
      }),
    listOfficeGoals: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/office/goals",
      }),
    getOfficeGoal: (goalId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/goals/${encodeURIComponent(goalId)}`,
      }),
    createOfficeGoal: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/goals",
        body,
      }),
    updateOfficeGoal: (goalId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/office/goals/${encodeURIComponent(goalId)}`,
        body,
      }),
    listOfficeAssignments: () =>
      http.requestWithMeta({
        method: "GET",
        path: "/v1/office/assignments",
      }),
    getOfficeAssignment: (assignmentId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/assignments/${encodeURIComponent(assignmentId)}`,
      }),
    createOfficeAssignment: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/assignments",
        body,
      }),
    updateOfficeAssignment: (assignmentId, body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: `/v1/office/assignments/${encodeURIComponent(assignmentId)}`,
        body,
      }),
    launchOfficeAssignment: (assignmentId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/office/assignments/${encodeURIComponent(assignmentId)}/launch`,
        body: {},
      }),
    cancelOfficeAssignment: (assignmentId) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/office/assignments/${encodeURIComponent(assignmentId)}/cancel`,
        body: {},
      }),
    listOfficeThreads: (query) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/threads${officeCollaborationQuerySuffix(query)}`,
      }),
    createOfficeThread: (body) =>
      http.requestWithMeta({
        method: "POST",
        path: "/v1/office/threads",
        body,
      }),
    getOfficeThread: (threadId) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/threads/${encodeURIComponent(threadId)}`,
      }),
    listOfficeThreadMessages: (threadId, query) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/threads/${encodeURIComponent(threadId)}/messages${officeCollaborationQuerySuffix(query)}`,
      }),
    postOfficeThreadMessage: (threadId, body) =>
      http.requestWithMeta({
        method: "POST",
        path: `/v1/office/threads/${encodeURIComponent(threadId)}/messages`,
        body,
      }),
    listOfficeInbox: (query) =>
      http.requestWithMeta({
        method: "GET",
        path: `/v1/office/inbox${officeCollaborationQuerySuffix(query)}`,
      }),
    updateOfficeInboxReadState: (body) =>
      http.requestWithMeta({
        method: "PATCH",
        path: "/v1/office/inbox/read-state",
        body,
      }),
  };
}
