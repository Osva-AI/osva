import type { IncomingMessage, ServerResponse } from "node:http";

import type {
  AgentId,
  AgentVersionId,
  ApprovalRequestId,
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
  OfficeThreadId,
  OfficeWorkerId,
  RoleId,
  TeamId,
} from "@osva-ai/contracts";

import {
  buildArtifactDownloadHeaders,
  filenameFromContentDisposition,
  parseConsoleArtifactId,
  pipeArtifactBodyToResponse,
} from "../artifact-download.js";
import {
  buildRunLiveStreamProxyHeaders,
  pipeRunLiveStreamToResponse,
  releaseRunLiveStreamSlot,
  tryAcquireRunLiveStreamSlot,
} from "../run-live-stream-proxy.js";
import { ConsoleConfigurationError } from "../config.js";
import {
  emitConsoleRequestGuardDenial,
  emitConsoleRequestTooLarge,
} from "../console-security-events.js";
import type { ConsoleConfig } from "../config.js";
import { mapOsvaError, sendJson } from "../console-http.js";
import { ConsoleUpstreamHttpError } from "../human-session-upstream.js";
import type { ConsoleOsvaClient } from "../osva-client.js";
import { readJsonBody } from "../read-json-body.js";
import { evaluateConsoleApiRequestGuard } from "../request-guard.js";
import { resolveConsoleClient } from "../resolve-console-client.js";
import type { ResponseSecurityOptions } from "../response-security.js";
import { appendSessionSetCookieLines } from "../session-cookie.js";
import { upstreamRequestIdHeaders } from "../upstream-response.js";
import { tryHandleConsoleAuthApiRequest } from "./auth-api.js";

export interface ConsoleApiDependencies {
  readonly config: ConsoleConfig | undefined;
  readonly legacyClient: ConsoleOsvaClient | undefined;
  readonly testClient: ConsoleOsvaClient | undefined;
  readonly security: ResponseSecurityOptions;
  readonly allowedOrigins?: readonly string[];
}

export async function handleConsoleApiRequest(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  searchParams: URLSearchParams,
  deps: ConsoleApiDependencies,
): Promise<boolean> {
  if (!pathname.startsWith("/api/v1/")) {
    return false;
  }

  const guard = evaluateConsoleApiRequestGuard(request, {
    allowedOrigins: deps.allowedOrigins ?? [],
  });
  if (!guard.allowed) {
    emitConsoleRequestGuardDenial(guard);
    sendJson(
      response,
      guard.status,
      { error: guard.error, code: guard.code },
      {},
      deps.security,
    );
    return true;
  }

  const method = request.method ?? "GET";

  if (browserAuthorizationPresent(request)) {
    sendJson(
      response,
      403,
      {
        error: "Browser Authorization headers are not accepted by the Console.",
        code: "invalid_request",
      },
      {},
      deps.security,
    );
    return true;
  }

  if (
    deps.config !== undefined &&
    !deps.config.legacyApiKeyMode &&
    (pathname.startsWith("/api/v1/auth/") ||
      pathname === "/api/v1/me/workspaces")
  ) {
    try {
      const authHandled = await tryHandleConsoleAuthApiRequest(
        request,
        response,
        pathname,
        method,
        {
          config: deps.config,
          security: deps.security,
          ctx: { incoming: request },
        },
      );
      if (authHandled) {
        return true;
      }
    } catch (error) {
      forwardUpstreamErrorCookies(response, error);
      const mapped = mapOsvaError(error);
      sendJson(
        response,
        mapped.status,
        mapped.body,
        upstreamRequestIdHeaders(mapped.requestId ?? mapped.body.requestId),
        deps.security,
      );
      return true;
    }
  }

  const clientResolution = resolveConsoleClient(request, {
    config: deps.config,
    legacyClient: deps.legacyClient,
    testClient: deps.testClient,
  });
  const { client } = clientResolution;

  if (client === undefined) {
    sendJson(
      response,
      503,
      {
        error:
          "Console is not configured. Set OSVA_BASE_URL and ensure the control plane is reachable.",
        code: "console_not_configured",
      },
      {},
      deps.security,
    );
    return true;
  }

  try {
    const managedCredentialVersionRevokeMatch = pathname.match(
      /^\/api\/v1\/managed-credentials\/([^/]+)\/versions\/([^/]+)\/revoke$/,
    );
    if (managedCredentialVersionRevokeMatch !== null && method === "POST") {
      await readJsonBody(request);
      const revoked = await client.revokeManagedCredentialVersion(
        managedCredentialVersionRevokeMatch[1] ?? "",
        managedCredentialVersionRevokeMatch[2] ?? "",
      );
      sendJson(
        response,
        revoked.status ?? 200,
        revoked.data,
        upstreamRequestIdHeaders(revoked.requestId),
        deps.security,
      );
      return true;
    }

    const managedCredentialMatch = pathname.match(
      /^\/api\/v1\/managed-credentials(?:\/([^/]+)(?:\/(versions|disable|revoke|enable))?)?$/,
    );
    if (managedCredentialMatch !== null) {
      const credentialId = managedCredentialMatch[1];
      const action = managedCredentialMatch[2];
      if (credentialId === undefined && method === "GET") {
        const listed = await client.listManagedCredentials();
        sendJson(
          response,
          listed.status ?? 200,
          listed.data,
          upstreamRequestIdHeaders(listed.requestId),
          deps.security,
        );
        return true;
      }
      if (credentialId === undefined && method === "POST") {
        const body = await readJsonBody(request);
        const created = await client.createManagedCredential(body);
        sendJson(
          response,
          created.status ?? 201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }
      if (
        credentialId !== undefined &&
        action === undefined &&
        method === "GET"
      ) {
        const credential = await client.getManagedCredential(credentialId);
        sendJson(
          response,
          credential.status ?? 200,
          credential.data,
          upstreamRequestIdHeaders(credential.requestId),
          deps.security,
        );
        return true;
      }
      if (
        credentialId !== undefined &&
        action === "versions" &&
        method === "POST"
      ) {
        const body = await readJsonBody(request);
        const rotated = await client.rotateManagedCredential(
          credentialId,
          body,
        );
        sendJson(
          response,
          rotated.status ?? 201,
          rotated.data,
          upstreamRequestIdHeaders(rotated.requestId),
          deps.security,
        );
        return true;
      }
      if (
        credentialId !== undefined &&
        action === "disable" &&
        method === "POST"
      ) {
        const disabled = await client.disableManagedCredential(credentialId);
        sendJson(
          response,
          disabled.status ?? 200,
          disabled.data,
          upstreamRequestIdHeaders(disabled.requestId),
          deps.security,
        );
        return true;
      }
      if (
        credentialId !== undefined &&
        action === "revoke" &&
        method === "POST"
      ) {
        const revoked = await client.revokeManagedCredential(credentialId);
        sendJson(
          response,
          revoked.status ?? 200,
          revoked.data,
          upstreamRequestIdHeaders(revoked.requestId),
          deps.security,
        );
        return true;
      }
      if (
        credentialId !== undefined &&
        action === "enable" &&
        method === "POST"
      ) {
        const enabled = await client.enableManagedCredential(credentialId);
        sendJson(
          response,
          enabled.status ?? 200,
          enabled.data,
          upstreamRequestIdHeaders(enabled.requestId),
          deps.security,
        );
        return true;
      }
      sendJson(
        response,
        405,
        { status: "method_not_allowed" },
        {},
        deps.security,
      );
      return true;
    }

    if (method === "POST") {
      const approvalDecisionMatch = pathname.match(
        /^\/api\/v1\/approval-requests\/([^/]+)\/decision$/,
      );
      if (approvalDecisionMatch !== null) {
        const body = await readJsonBody(request);
        const decided = await client.decideApprovalRequest(
          approvalDecisionMatch[1] as ApprovalRequestId,
          body,
        );
        sendJson(
          response,
          200,
          decided.data,
          upstreamRequestIdHeaders(decided.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/workflow-events") {
        const body = await readJsonBody(request);
        const ingested = await client.ingestWorkflowEvent(body);
        sendJson(
          response,
          201,
          ingested.data,
          upstreamRequestIdHeaders(ingested.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/builder/proposals/generate") {
        const body = await readJsonBody(request);
        const out = await client.generateBuilderProposal(body);
        sendJson(
          response,
          out.status ?? 200,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/builder/proposals/refine") {
        const body = await readJsonBody(request);
        const out = await client.refineBuilderProposal(body);
        sendJson(
          response,
          out.status ?? 200,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/builder/proposals/validate") {
        const body = await readJsonBody(request);
        const out = await client.validateBuilderProposal(body);
        sendJson(
          response,
          200,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/builder/publications/prepare") {
        const body = await readJsonBody(request);
        const out = await client.prepareBuilderPublication(body);
        sendJson(
          response,
          200,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/builder/publications") {
        const body = await readJsonBody(request);
        const out = await client.publishBuilderProposal(body);
        sendJson(
          response,
          out.status ?? 201,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      const publicationReceiptMatch =
        /^\/api\/v1\/builder\/publications\/([^/]+)$/.exec(pathname);
      if (publicationReceiptMatch !== null) {
        const publicationId = publicationReceiptMatch[1]!;
        const out = await client.getBuilderPublicationReceipt(publicationId);
        sendJson(
          response,
          out.status ?? 200,
          out.data,
          upstreamRequestIdHeaders(out.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/workflows") {
        const body = await readJsonBody(request);
        const created = await client.createWorkflow(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const workflowVersionPostMatch = pathname.match(
        /^\/api\/v1\/workflows\/([^/]+)\/versions$/,
      );
      if (workflowVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.appendWorkflowVersion(
          workflowVersionPostMatch[1] as WorkflowId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/workflow-runs") {
        const body = await readJsonBody(request);
        const created = await client.createWorkflowRun(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/api-keys") {
        const body = await readJsonBody(request);
        const created = await client.createApiKey(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const apiKeyRevokeMatch = pathname.match(
        /^\/api\/v1\/api-keys\/([^/]+)\/revoke$/,
      );
      if (apiKeyRevokeMatch !== null) {
        const revoked = await client.revokeApiKey(apiKeyRevokeMatch[1] ?? "");
        sendJson(
          response,
          200,
          revoked.data,
          upstreamRequestIdHeaders(revoked.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/agents") {
        const body = await readJsonBody(request);
        const created = await client.createAgent(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/model-provider-connections") {
        const body = await readJsonBody(request);
        const created = await client.createModelProviderConnection(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/model-profiles") {
        const body = await readJsonBody(request);
        const created = await client.createModelProfile(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/inference-budget-policies") {
        const body = await readJsonBody(request);
        const created = await client.createInferenceBudgetPolicy(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/workspace-inference-budget/activate") {
        const body = await readJsonBody(request);
        const activated = await client.activateWorkspaceInferenceBudget(body);
        sendJson(
          response,
          200,
          activated.data,
          upstreamRequestIdHeaders(activated.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/workspace-inference-budget/disable") {
        await readJsonBody(request);
        const disabled = await client.disableWorkspaceInferenceBudget();
        sendJson(
          response,
          200,
          disabled.data,
          upstreamRequestIdHeaders(disabled.requestId),
          deps.security,
        );
        return true;
      }

      const inferenceBudgetVersionPostMatch = pathname.match(
        /^\/api\/v1\/inference-budget-policies\/([^/]+)\/versions$/,
      );
      if (inferenceBudgetVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.appendInferenceBudgetPolicyVersion(
          inferenceBudgetVersionPostMatch[1] ?? "",
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const modelProfileLifecyclePostMatch = pathname.match(
        /^\/api\/v1\/model-profiles\/([^/]+)\/(archive|restore)$/,
      );
      if (modelProfileLifecyclePostMatch !== null) {
        const modelProfileId = modelProfileLifecyclePostMatch[1] ?? "";
        const action = modelProfileLifecyclePostMatch[2];
        const updated =
          action === "archive"
            ? await client.archiveModelProfile(modelProfileId)
            : await client.restoreModelProfile(modelProfileId);
        sendJson(
          response,
          updated.status ?? 200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const connectionLifecyclePostMatch = pathname.match(
        /^\/api\/v1\/model-provider-connections\/([^/]+)\/(archive|restore)$/,
      );
      if (connectionLifecyclePostMatch !== null) {
        const connectionId = connectionLifecyclePostMatch[1] ?? "";
        const action = connectionLifecyclePostMatch[2];
        const updated =
          action === "archive"
            ? await client.archiveModelProviderConnection(connectionId)
            : await client.restoreModelProviderConnection(connectionId);
        sendJson(
          response,
          updated.status ?? 200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const modelProfileVersionPostMatch = pathname.match(
        /^\/api\/v1\/model-profiles\/([^/]+)\/versions$/,
      );
      if (modelProfileVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.appendModelProfileVersion(
          modelProfileVersionPostMatch[1] ?? "",
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const connectionVersionPostMatch = pathname.match(
        /^\/api\/v1\/model-provider-connections\/([^/]+)\/versions$/,
      );
      if (connectionVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.appendModelProviderConnectionVersion(
          connectionVersionPostMatch[1] ?? "",
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const connectionTestMatch = pathname.match(
        /^\/api\/v1\/model-provider-connections\/([^/]+)\/versions\/([^/]+)\/test$/,
      );
      if (connectionTestMatch !== null) {
        const body = await readJsonBody(request);
        const result = await client.testModelProviderConnectionVersion(
          connectionTestMatch[1] ?? "",
          connectionTestMatch[2] ?? "",
          body,
        );
        sendJson(
          response,
          200,
          result.data,
          upstreamRequestIdHeaders(result.requestId),
          deps.security,
        );
        return true;
      }

      const agentVersionPostMatch = pathname.match(
        /^\/api\/v1\/agents\/([^/]+)\/versions$/,
      );
      if (agentVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.createAgentVersion(
          agentVersionPostMatch[1] as AgentId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/runs") {
        const body = await readJsonBody(request);
        const created = await client.createRun(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/connectors") {
        const body = await readJsonBody(request);
        const created = await client.createConnector(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/connectors/import-mcp-tools") {
        const body = await readJsonBody(request);
        const imported = await client.importMcpTools(body);
        sendJson(
          response,
          200,
          imported.data,
          upstreamRequestIdHeaders(imported.requestId),
          deps.security,
        );
        return true;
      }

      const connectorVersionPostMatch = pathname.match(
        /^\/api\/v1\/connectors\/([^/]+)\/versions$/,
      );
      if (connectorVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.appendConnectorVersion(
          connectorVersionPostMatch[1] as ConnectorId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const connectorDiscoverMatch = pathname.match(
        /^\/api\/v1\/connectors\/([^/]+)\/versions\/([^/]+)\/discover$/,
      );
      if (connectorDiscoverMatch !== null) {
        const discovered = await client.discoverConnectorTools(
          connectorDiscoverMatch[1] as ConnectorId,
          connectorDiscoverMatch[2] as ConnectorVersionId,
        );
        sendJson(
          response,
          200,
          discovered.data,
          upstreamRequestIdHeaders(discovered.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/knowledge-sources") {
        const body = await readJsonBody(request);
        const created = await client.createKnowledgeSource(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const knowledgeSourceIndexesPostMatch = pathname.match(
        /^\/api\/v1\/knowledge-sources\/([^/]+)\/indexes$/,
      );
      if (knowledgeSourceIndexesPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.createKnowledgeIndex(
          knowledgeSourceIndexesPostMatch[1] as KnowledgeSourceId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const knowledgeIndexRetryPostMatch = pathname.match(
        /^\/api\/v1\/knowledge-indexes\/([^/]+)\/retry$/,
      );
      if (knowledgeIndexRetryPostMatch !== null) {
        const retried = await client.retryKnowledgeIndex(
          knowledgeIndexRetryPostMatch[1] as KnowledgeIndexId,
        );
        sendJson(
          response,
          200,
          retried.data,
          upstreamRequestIdHeaders(retried.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/knowledge/retrieve") {
        const body = await readJsonBody(request);
        const retrieved = await client.retrieveKnowledge(body);
        sendJson(
          response,
          200,
          retrieved.data,
          upstreamRequestIdHeaders(retrieved.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/memory/namespaces") {
        const body = await readJsonBody(request);
        const created = await client.createMemoryNamespace(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/evaluation-suites") {
        const body = await readJsonBody(request);
        const created = await client.createEvaluationSuite(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const evaluationSuiteVersionPostMatch = pathname.match(
        /^\/api\/v1\/evaluation-suites\/([^/]+)\/versions$/,
      );
      if (evaluationSuiteVersionPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.createEvaluationSuiteVersion(
          evaluationSuiteVersionPostMatch[1] as EvaluationSuiteId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/evaluation-runs") {
        const body = await readJsonBody(request);
        const created = await client.createEvaluationRun(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const officeThreadMessagesPostMatch = pathname.match(
        /^\/api\/v1\/office\/threads\/([^/]+)\/messages$/,
      );
      if (officeThreadMessagesPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.postOfficeThreadMessage(
          officeThreadMessagesPostMatch[1]!,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/threads") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeThread(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/workers") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeWorker(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/roles") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeRole(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/teams") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeTeam(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/goals") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeGoal(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      if (pathname === "/api/v1/office/assignments") {
        const body = await readJsonBody(request);
        const created = await client.createOfficeAssignment(body);
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      const officeAssignmentLaunchPostMatch = pathname.match(
        /^\/api\/v1\/office\/assignments\/([^/]+)\/launch$/,
      );
      if (officeAssignmentLaunchPostMatch !== null) {
        const launched = await client.launchOfficeAssignment(
          officeAssignmentLaunchPostMatch[1] as AssignmentId,
        );
        sendJson(
          response,
          200,
          launched.data,
          upstreamRequestIdHeaders(launched.requestId),
          deps.security,
        );
        return true;
      }

      const officeAssignmentCancelPostMatch = pathname.match(
        /^\/api\/v1\/office\/assignments\/([^/]+)\/cancel$/,
      );
      if (officeAssignmentCancelPostMatch !== null) {
        const cancelled = await client.cancelOfficeAssignment(
          officeAssignmentCancelPostMatch[1] as AssignmentId,
        );
        sendJson(
          response,
          200,
          cancelled.data,
          upstreamRequestIdHeaders(cancelled.requestId),
          deps.security,
        );
        return true;
      }

      const officeTeamMembershipPostMatch = pathname.match(
        /^\/api\/v1\/office\/teams\/([^/]+)\/memberships$/,
      );
      if (officeTeamMembershipPostMatch !== null) {
        const body = await readJsonBody(request);
        const created = await client.addTeamMembership(
          officeTeamMembershipPostMatch[1] as TeamId,
          body,
        );
        sendJson(
          response,
          201,
          created.data,
          upstreamRequestIdHeaders(created.requestId),
          deps.security,
        );
        return true;
      }

      sendJson(
        response,
        405,
        { error: "Method not allowed." },
        { Allow: "GET, POST, PATCH" },
        deps.security,
      );
      return true;
    }

    if (method === "PATCH") {
      if (pathname === "/api/v1/office/inbox/read-state") {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeInboxReadState(body);
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const officeWorkerPatchMatch = pathname.match(
        /^\/api\/v1\/office\/workers\/([^/]+)$/,
      );
      if (officeWorkerPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeWorker(
          officeWorkerPatchMatch[1] as OfficeWorkerId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const officeRolePatchMatch = pathname.match(
        /^\/api\/v1\/office\/roles\/([^/]+)$/,
      );
      if (officeRolePatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeRole(
          officeRolePatchMatch[1] as RoleId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const officeTeamPatchMatch = pathname.match(
        /^\/api\/v1\/office\/teams\/([^/]+)$/,
      );
      if (officeTeamPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeTeam(
          officeTeamPatchMatch[1] as TeamId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const officeGoalPatchMatch = pathname.match(
        /^\/api\/v1\/office\/goals\/([^/]+)$/,
      );
      if (officeGoalPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeGoal(
          officeGoalPatchMatch[1] as GoalId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const officeAssignmentPatchMatch = pathname.match(
        /^\/api\/v1\/office\/assignments\/([^/]+)$/,
      );
      if (officeAssignmentPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateOfficeAssignment(
          officeAssignmentPatchMatch[1] as AssignmentId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const modelProfilePatchMatch = pathname.match(
        /^\/api\/v1\/model-profiles\/([^/]+)$/,
      );
      if (modelProfilePatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateModelProfile(
          modelProfilePatchMatch[1] ?? "",
          body,
        );
        sendJson(
          response,
          updated.status ?? 200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const connectionPatchMatch = pathname.match(
        /^\/api\/v1\/model-provider-connections\/([^/]+)$/,
      );
      if (connectionPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateModelProviderConnection(
          connectionPatchMatch[1] ?? "",
          body,
        );
        sendJson(
          response,
          updated.status ?? 200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      const connectorPatchMatch = pathname.match(
        /^\/api\/v1\/connectors\/([^/]+)$/,
      );
      if (connectorPatchMatch !== null) {
        const body = await readJsonBody(request);
        const updated = await client.updateConnector(
          connectorPatchMatch[1] as ConnectorId,
          body,
        );
        sendJson(
          response,
          200,
          updated.data,
          upstreamRequestIdHeaders(updated.requestId),
          deps.security,
        );
        return true;
      }

      sendJson(
        response,
        405,
        { error: "Method not allowed." },
        { Allow: "GET, POST, PATCH" },
        deps.security,
      );
      return true;
    }

    if (method === "DELETE") {
      const modelProfileDeleteMatch = pathname.match(
        /^\/api\/v1\/model-profiles\/([^/]+)$/,
      );
      if (modelProfileDeleteMatch !== null) {
        const deleted = await client.deleteModelProfile(
          modelProfileDeleteMatch[1] ?? "",
        );
        sendJson(
          response,
          deleted.status ?? 200,
          deleted.data,
          upstreamRequestIdHeaders(deleted.requestId),
          deps.security,
        );
        return true;
      }

      const connectionDeleteMatch = pathname.match(
        /^\/api\/v1\/model-provider-connections\/([^/]+)$/,
      );
      if (connectionDeleteMatch !== null) {
        const deleted = await client.deleteModelProviderConnection(
          connectionDeleteMatch[1] ?? "",
        );
        sendJson(
          response,
          deleted.status ?? 200,
          deleted.data,
          upstreamRequestIdHeaders(deleted.requestId),
          deps.security,
        );
        return true;
      }

      sendJson(
        response,
        405,
        { error: "Method not allowed." },
        { Allow: "GET, POST, PATCH, DELETE" },
        deps.security,
      );
      return true;
    }

    if (method !== "GET") {
      sendJson(
        response,
        405,
        { error: "Method not allowed." },
        { Allow: "GET, POST, PATCH" },
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/runs") {
      const listed = await client.listRuns({
        agentId: searchParams.get("agentId") ?? undefined,
        agentVersionId: searchParams.get("agentVersionId") ?? undefined,
        status: searchParams.get("status") ?? undefined,
        limit: parseOptionalInt(searchParams.get("limit")),
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const runStreamMatch = pathname.match(/^\/api\/v1\/runs\/([^/]+)\/stream$/);
    if (runStreamMatch !== null) {
      if (clientResolution.mode === "legacy_api_key") {
        sendJson(
          response,
          503,
          {
            error: "Run live stream requires human session.",
            code: "run_live_stream_unavailable",
          },
          {},
          deps.security,
        );
        return true;
      }
      if (!tryAcquireRunLiveStreamSlot()) {
        sendJson(
          response,
          503,
          {
            error: "Too many live stream connections.",
            code: "run_live_stream_capacity",
          },
          {},
          deps.security,
        );
        return true;
      }
      const upstreamAbort = new AbortController();
      request.once("close", () => {
        upstreamAbort.abort();
      });
      try {
        const streamed = await client.streamRunLive(
          runStreamMatch[1] as RunId,
          upstreamAbort.signal,
        );
        if (!streamed.status.toString().startsWith("2")) {
          releaseRunLiveStreamSlot();
          let body: Record<string, unknown> = {
            error: "Live stream request failed.",
            code: "upstream_error",
          };
          if (streamed.body !== null) {
            const text = await readableStreamToText(streamed.body);
            try {
              const parsed = JSON.parse(text) as unknown;
              if (typeof parsed === "object" && parsed !== null) {
                body = parsed as Record<string, unknown>;
              }
            } catch {
              // keep default body
            }
          }
          sendJson(
            response,
            streamed.status,
            body,
            upstreamRequestIdHeaders(streamed.requestId),
            deps.security,
          );
          return true;
        }
        if (streamed.body === null) {
          releaseRunLiveStreamSlot();
          sendJson(
            response,
            503,
            {
              error: "Live stream unavailable.",
              code: "unavailable",
              requestId: streamed.requestId,
            },
            upstreamRequestIdHeaders(streamed.requestId),
            deps.security,
          );
          return true;
        }
        response.writeHead(
          streamed.status,
          buildRunLiveStreamProxyHeaders({
            contentType: streamed.headers.get("content-type") ?? undefined,
            requestId: streamed.requestId,
          }),
        );
        await pipeRunLiveStreamToResponse({
          body: streamed.body,
          request,
          response,
        });
      } catch (error) {
        releaseRunLiveStreamSlot();
        forwardUpstreamErrorCookies(response, error);
        const mapped = mapOsvaError(error);
        sendJson(
          response,
          mapped.status,
          mapped.body,
          upstreamRequestIdHeaders(mapped.requestId ?? mapped.body.requestId),
          deps.security,
        );
      }
      return true;
    }

    const runMatch = pathname.match(/^\/api\/v1\/runs\/([^/]+)$/);
    if (runMatch !== null) {
      const run = await client.getRun(runMatch[1] as RunId);
      sendJson(
        response,
        200,
        run.data,
        upstreamRequestIdHeaders(run.requestId),
        deps.security,
      );
      return true;
    }

    const attemptsMatch = pathname.match(
      /^\/api\/v1\/runs\/([^/]+)\/attempts$/,
    );
    if (attemptsMatch !== null) {
      const attempts = await client.listAttempts(attemptsMatch[1] as RunId);
      sendJson(
        response,
        200,
        attempts.data,
        upstreamRequestIdHeaders(attempts.requestId),
        deps.security,
      );
      return true;
    }

    const attemptMatch = pathname.match(
      /^\/api\/v1\/runs\/([^/]+)\/attempts\/([^/]+)$/,
    );
    if (attemptMatch !== null) {
      const attempt = await client.getAttempt(
        attemptMatch[1] as RunId,
        attemptMatch[2] as RunAttemptId,
      );
      sendJson(
        response,
        200,
        attempt.data,
        upstreamRequestIdHeaders(attempt.requestId),
        deps.security,
      );
      return true;
    }

    const stepsMatch = pathname.match(
      /^\/api\/v1\/runs\/([^/]+)\/attempts\/([^/]+)\/steps$/,
    );
    if (stepsMatch !== null) {
      const steps = await client.listAllSteps(
        stepsMatch[1] as RunId,
        stepsMatch[2] as RunAttemptId,
      );
      sendJson(
        response,
        200,
        steps.data,
        upstreamRequestIdHeaders(steps.requestId),
        deps.security,
      );
      return true;
    }

    const stepMatch = pathname.match(
      /^\/api\/v1\/runs\/([^/]+)\/attempts\/([^/]+)\/steps\/([^/]+)$/,
    );
    if (stepMatch !== null) {
      const step = await client.getStep(
        stepMatch[1] as RunId,
        stepMatch[2] as RunAttemptId,
        stepMatch[3] as RunStepId,
      );
      sendJson(
        response,
        200,
        step.data,
        upstreamRequestIdHeaders(step.requestId),
        deps.security,
      );
      return true;
    }

    const usageMatch = pathname.match(
      /^\/api\/v1\/runs\/([^/]+)\/attempts\/([^/]+)\/usage$/,
    );
    if (usageMatch !== null) {
      const usage = await client.getUsage(
        usageMatch[1] as RunId,
        usageMatch[2] as RunAttemptId,
      );
      sendJson(
        response,
        200,
        usage.data,
        upstreamRequestIdHeaders(usage.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/api-keys") {
      const listed = await client.listApiKeys();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/agents") {
      const listed = await client.listAgents();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/tools") {
      const listed = await client.listTools();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const toolVersionItemMatch = pathname.match(
      /^\/api\/v1\/tools\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (toolVersionItemMatch !== null) {
      const version = await client.getToolVersion(
        toolVersionItemMatch[1] as ToolId,
        toolVersionItemMatch[2] as ToolVersionId,
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    const toolVersionsMatch = pathname.match(
      /^\/api\/v1\/tools\/([^/]+)\/versions$/,
    );
    if (toolVersionsMatch !== null) {
      const versions = await client.listToolVersions(
        toolVersionsMatch[1] as ToolId,
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const toolItemMatch = pathname.match(/^\/api\/v1\/tools\/([^/]+)$/);
    if (toolItemMatch !== null) {
      const tool = await client.getTool(toolItemMatch[1] as ToolId);
      sendJson(
        response,
        200,
        tool.data,
        upstreamRequestIdHeaders(tool.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/connectors") {
      const listed = await client.listConnectors();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const connectorVersionItemMatch = pathname.match(
      /^\/api\/v1\/connectors\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (connectorVersionItemMatch !== null) {
      const version = await client.getConnectorVersion(
        connectorVersionItemMatch[1] as ConnectorId,
        connectorVersionItemMatch[2] as ConnectorVersionId,
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    const connectorVersionsMatch = pathname.match(
      /^\/api\/v1\/connectors\/([^/]+)\/versions$/,
    );
    if (connectorVersionsMatch !== null) {
      const versions = await client.listConnectorVersions(
        connectorVersionsMatch[1] as ConnectorId,
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const connectorItemMatch = pathname.match(
      /^\/api\/v1\/connectors\/([^/]+)$/,
    );
    if (connectorItemMatch !== null) {
      const connector = await client.getConnector(
        connectorItemMatch[1] as ConnectorId,
      );
      sendJson(
        response,
        200,
        connector.data,
        upstreamRequestIdHeaders(connector.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/model-resource-dependencies") {
      const usage = await client.getModelResourceUsage();
      sendJson(
        response,
        usage.status ?? 200,
        usage.data,
        upstreamRequestIdHeaders(usage.requestId),
        deps.security,
      );
      return true;
    }

    const modelProfileDependenciesMatch = pathname.match(
      /^\/api\/v1\/model-profiles\/([^/]+)\/dependencies$/,
    );
    if (modelProfileDependenciesMatch !== null) {
      const report = await client.getModelProfileDependencies(
        modelProfileDependenciesMatch[1] ?? "",
      );
      sendJson(
        response,
        report.status ?? 200,
        report.data,
        upstreamRequestIdHeaders(report.requestId),
        deps.security,
      );
      return true;
    }

    const connectionDependenciesMatch = pathname.match(
      /^\/api\/v1\/model-provider-connections\/([^/]+)\/dependencies$/,
    );
    if (connectionDependenciesMatch !== null) {
      const report = await client.getModelProviderConnectionDependencies(
        connectionDependenciesMatch[1] ?? "",
      );
      sendJson(
        response,
        report.status ?? 200,
        report.data,
        upstreamRequestIdHeaders(report.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/model-profiles") {
      const listed = await client.listModelProfiles();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/inference-budget-policies") {
      const listed = await client.listInferenceBudgetPolicies();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/workspace-inference-budget/configuration") {
      const configuration =
        await client.getWorkspaceInferenceBudgetConfiguration();
      sendJson(
        response,
        200,
        configuration.data,
        upstreamRequestIdHeaders(configuration.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/workspace-inference-budget/activation") {
      const activation = await client.getWorkspaceInferenceBudgetActivation();
      sendJson(
        response,
        200,
        activation.data,
        upstreamRequestIdHeaders(activation.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/workspace-inference-budget/period-usage") {
      const periodKey = searchParams.get("periodKey") ?? undefined;
      const usage = await client.getInferenceBudgetPeriodUsage(periodKey);
      sendJson(
        response,
        200,
        usage.data,
        upstreamRequestIdHeaders(usage.requestId),
        deps.security,
      );
      return true;
    }

    const inferenceBudgetVersionsMatch = pathname.match(
      /^\/api\/v1\/inference-budget-policies\/([^/]+)\/versions$/,
    );
    if (inferenceBudgetVersionsMatch !== null) {
      const versions = await client.listInferenceBudgetPolicyVersions(
        inferenceBudgetVersionsMatch[1] ?? "",
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const inferenceBudgetPolicyVersionMatch = pathname.match(
      /^\/api\/v1\/inference-budget-policy-versions\/([^/]+)$/,
    );
    if (inferenceBudgetPolicyVersionMatch !== null) {
      const version = await client.getInferenceBudgetPolicyVersion(
        inferenceBudgetPolicyVersionMatch[1] ?? "",
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    const modelProfileVersionsMatch = pathname.match(
      /^\/api\/v1\/model-profiles\/([^/]+)\/versions$/,
    );
    if (modelProfileVersionsMatch !== null) {
      const versions = await client.listModelProfileVersions(
        modelProfileVersionsMatch[1] ?? "",
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/model-provider-connections") {
      const listed = await client.listModelProviderConnections();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const connectionModelsMatch = pathname.match(
      /^\/api\/v1\/model-provider-connections\/([^/]+)\/versions\/([^/]+)\/models$/,
    );
    if (connectionModelsMatch !== null && method === "GET") {
      const refresh = searchParams.get("refresh");
      const catalog = await client.listProviderModels(
        connectionModelsMatch[1] ?? "",
        connectionModelsMatch[2] ?? "",
        refresh === "1" || refresh === "true",
      );
      sendJson(
        response,
        catalog.status ?? 200,
        catalog.data,
        upstreamRequestIdHeaders(catalog.requestId),
        deps.security,
      );
      return true;
    }

    const connectionVersionsMatch = pathname.match(
      /^\/api\/v1\/model-provider-connections\/([^/]+)\/versions$/,
    );
    if (connectionVersionsMatch !== null) {
      const versions = await client.listModelProviderConnectionVersions(
        connectionVersionsMatch[1] ?? "",
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const agentVersionItemMatch = pathname.match(
      /^\/api\/v1\/agents\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (agentVersionItemMatch !== null) {
      const version = await client.getAgentVersion(
        agentVersionItemMatch[1] as AgentId,
        agentVersionItemMatch[2] as AgentVersionId,
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    const agentVersionsMatch = pathname.match(
      /^\/api\/v1\/agents\/([^/]+)\/versions$/,
    );
    if (agentVersionsMatch !== null) {
      const versions = await client.listAgentVersions(
        agentVersionsMatch[1] as AgentId,
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const agentItemMatch = pathname.match(/^\/api\/v1\/agents\/([^/]+)$/);
    if (agentItemMatch !== null) {
      const agent = await client.getAgent(agentItemMatch[1] as AgentId);
      sendJson(
        response,
        200,
        agent.data,
        upstreamRequestIdHeaders(agent.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/workflows") {
      const listed = await client.listWorkflows();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const workflowMatch = pathname.match(/^\/api\/v1\/workflows\/([^/]+)$/);
    if (workflowMatch !== null) {
      const workflow = await client.getWorkflow(workflowMatch[1] as WorkflowId);
      sendJson(
        response,
        200,
        workflow.data,
        upstreamRequestIdHeaders(workflow.requestId),
        deps.security,
      );
      return true;
    }

    const workflowVersionsMatch = pathname.match(
      /^\/api\/v1\/workflows\/([^/]+)\/versions$/,
    );
    if (workflowVersionsMatch !== null) {
      const versions = await client.listWorkflowVersions(
        workflowVersionsMatch[1] as WorkflowId,
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const workflowVersionMatch = pathname.match(
      /^\/api\/v1\/workflows\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (workflowVersionMatch !== null) {
      const version = await client.getWorkflowVersion(
        workflowVersionMatch[1] as WorkflowId,
        workflowVersionMatch[2] as WorkflowVersionId,
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/workflow-runs") {
      const listed = await client.listWorkflowRuns({
        workflowId: searchParams.get("workflowId") ?? undefined,
        workflowVersionId: searchParams.get("workflowVersionId") ?? undefined,
        status: searchParams.get("status") ?? undefined,
        limit: parseOptionalInt(searchParams.get("limit")),
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const workflowRunMatch = pathname.match(
      /^\/api\/v1\/workflow-runs\/([^/]+)$/,
    );
    if (workflowRunMatch !== null) {
      const workflowRun = await client.getWorkflowRun(
        workflowRunMatch[1] as WorkflowRunId,
      );
      sendJson(
        response,
        200,
        workflowRun.data,
        upstreamRequestIdHeaders(workflowRun.requestId),
        deps.security,
      );
      return true;
    }

    const approvalMatch = pathname.match(
      /^\/api\/v1\/approval-requests\/([^/]+)$/,
    );
    if (approvalMatch !== null) {
      const approval = await client.getApprovalRequest(
        approvalMatch[1] as ApprovalRequestId,
      );
      sendJson(
        response,
        200,
        approval.data,
        upstreamRequestIdHeaders(approval.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/knowledge-sources") {
      const limitParam = searchParams.get("limit");
      const limit =
        limitParam === null ? undefined : Number.parseInt(limitParam, 10);
      const listed = await client.listKnowledgeSources({
        limit:
          limit !== undefined && Number.isInteger(limit) ? limit : undefined,
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const knowledgeSourceItemMatch = pathname.match(
      /^\/api\/v1\/knowledge-sources\/([^/]+)$/,
    );
    if (knowledgeSourceItemMatch !== null && method === "GET") {
      const source = await client.getKnowledgeSource(
        knowledgeSourceItemMatch[1] as KnowledgeSourceId,
      );
      sendJson(
        response,
        200,
        source.data,
        upstreamRequestIdHeaders(source.requestId),
        deps.security,
      );
      return true;
    }

    const knowledgeSourceIndexesMatch = pathname.match(
      /^\/api\/v1\/knowledge-sources\/([^/]+)\/indexes$/,
    );
    if (knowledgeSourceIndexesMatch !== null) {
      const sourceId = knowledgeSourceIndexesMatch[1] as KnowledgeSourceId;
      const limitParam = searchParams.get("limit");
      const limit =
        limitParam === null ? undefined : Number.parseInt(limitParam, 10);
      const listed = await client.listKnowledgeIndexes(sourceId, {
        limit:
          limit !== undefined && Number.isInteger(limit) ? limit : undefined,
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const knowledgeIndexItemMatch = pathname.match(
      /^\/api\/v1\/knowledge-indexes\/([^/]+)$/,
    );
    if (knowledgeIndexItemMatch !== null && method === "GET") {
      const index = await client.getKnowledgeIndex(
        knowledgeIndexItemMatch[1] as KnowledgeIndexId,
      );
      sendJson(
        response,
        200,
        index.data,
        upstreamRequestIdHeaders(index.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/evaluation-suites") {
      const listed = await client.listEvaluationSuites();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const evaluationSuiteMatch = pathname.match(
      /^\/api\/v1\/evaluation-suites\/([^/]+)$/,
    );
    if (evaluationSuiteMatch !== null) {
      const suite = await client.getEvaluationSuite(
        evaluationSuiteMatch[1] as EvaluationSuiteId,
      );
      sendJson(
        response,
        200,
        suite.data,
        upstreamRequestIdHeaders(suite.requestId),
        deps.security,
      );
      return true;
    }

    const evaluationSuiteVersionsMatch = pathname.match(
      /^\/api\/v1\/evaluation-suites\/([^/]+)\/versions$/,
    );
    if (evaluationSuiteVersionsMatch !== null) {
      const versions = await client.listEvaluationSuiteVersions(
        evaluationSuiteVersionsMatch[1] as EvaluationSuiteId,
      );
      sendJson(
        response,
        200,
        versions.data,
        upstreamRequestIdHeaders(versions.requestId),
        deps.security,
      );
      return true;
    }

    const evaluationSuiteVersionMatch = pathname.match(
      /^\/api\/v1\/evaluation-suites\/([^/]+)\/versions\/([^/]+)$/,
    );
    if (evaluationSuiteVersionMatch !== null) {
      const version = await client.getEvaluationSuiteVersion(
        evaluationSuiteVersionMatch[1] as EvaluationSuiteId,
        evaluationSuiteVersionMatch[2] as EvaluationSuiteVersionId,
      );
      sendJson(
        response,
        200,
        version.data,
        upstreamRequestIdHeaders(version.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/evaluation-runs") {
      const listed = await client.listEvaluationRuns({
        evaluationSuiteId: searchParams.get("evaluationSuiteId") ?? undefined,
        evaluationSuiteVersionId:
          searchParams.get("evaluationSuiteVersionId") ?? undefined,
        agentVersionId: searchParams.get("agentVersionId") ?? undefined,
        status: searchParams.get("status") ?? undefined,
        limit: parseOptionalInt(searchParams.get("limit")),
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const evaluationRunCaseResultsMatch = pathname.match(
      /^\/api\/v1\/evaluation-runs\/([^/]+)\/case-results$/,
    );
    if (evaluationRunCaseResultsMatch !== null) {
      const results = await client.listEvaluationCaseResults(
        evaluationRunCaseResultsMatch[1] as EvaluationRunId,
      );
      sendJson(
        response,
        200,
        results.data,
        upstreamRequestIdHeaders(results.requestId),
        deps.security,
      );
      return true;
    }

    const evaluationRunMatch = pathname.match(
      /^\/api\/v1\/evaluation-runs\/([^/]+)$/,
    );
    if (evaluationRunMatch !== null) {
      const evaluationRun = await client.getEvaluationRun(
        evaluationRunMatch[1] as EvaluationRunId,
      );
      sendJson(
        response,
        200,
        evaluationRun.data,
        upstreamRequestIdHeaders(evaluationRun.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/memory/namespaces") {
      const listed = await client.listMemoryNamespaces();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const memoryNamespaceItemMatch = pathname.match(
      /^\/api\/v1\/memory\/namespaces\/([^/]+)$/,
    );
    if (memoryNamespaceItemMatch !== null && method === "GET") {
      const namespace = await client.getMemoryNamespace(
        memoryNamespaceItemMatch[1] as MemoryNamespaceId,
      );
      sendJson(
        response,
        200,
        namespace.data,
        upstreamRequestIdHeaders(namespace.requestId),
        deps.security,
      );
      return true;
    }

    const memoryRecordsMatch = pathname.match(
      /^\/api\/v1\/memory\/namespaces\/([^/]+)\/records$/,
    );
    if (memoryRecordsMatch !== null && method === "GET") {
      const limitParam = searchParams.get("limit");
      const limit =
        limitParam === null ? undefined : Number.parseInt(limitParam, 10);
      const listed = await client.listMemoryRecords(
        memoryRecordsMatch[1] as MemoryNamespaceId,
        {
          prefix: searchParams.get("prefix") ?? undefined,
          limit:
            limit !== undefined && Number.isInteger(limit) ? limit : undefined,
          cursor: searchParams.get("cursor") ?? undefined,
        },
      );
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/artifacts") {
      const runIdParam = searchParams.get("runId");
      const runAttemptIdParam = searchParams.get("runAttemptId");
      const listed = await client.listArtifacts({
        runId:
          runIdParam === null || runIdParam.length === 0
            ? undefined
            : (runIdParam as RunId),
        runAttemptId:
          runAttemptIdParam === null || runAttemptIdParam.length === 0
            ? undefined
            : (runAttemptIdParam as RunAttemptId),
        limit: searchParams.get("limit") ?? undefined,
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const artifactContentMatch = pathname.match(
      /^\/api\/v1\/artifacts\/([^/]+)\/content$/,
    );
    if (artifactContentMatch !== null) {
      const artifactId = parseConsoleArtifactId(artifactContentMatch[1] ?? "");
      if (artifactId === undefined) {
        sendJson(
          response,
          400,
          { error: "Invalid artifact id.", code: "invalid_request" },
          {},
          deps.security,
        );
        return true;
      }

      const downloaded = await client.downloadArtifact(artifactId);
      if (downloaded.body === null) {
        sendJson(
          response,
          503,
          {
            error: "Requested resource is unavailable.",
            code: "unavailable",
            requestId: downloaded.requestId,
          },
          upstreamRequestIdHeaders(downloaded.requestId),
          deps.security,
        );
        return true;
      }

      const headers = buildArtifactDownloadHeaders({
        mediaType: headerValue(downloaded.headers, "content-type"),
        contentLength: headerValue(downloaded.headers, "content-length"),
        digest: headerValue(downloaded.headers, "digest"),
        filename: filenameFromContentDisposition(
          headerValue(downloaded.headers, "content-disposition"),
        ),
        requestId: downloaded.requestId,
      });
      response.writeHead(200, headers);
      try {
        await pipeArtifactBodyToResponse({
          body: downloaded.body,
          request,
          response,
        });
      } catch {
        if (!response.writableEnded) {
          response.destroy();
        }
      }
      return true;
    }

    const officeThreadMessagesMatch = pathname.match(
      /^\/api\/v1\/office\/threads\/([^/]+)\/messages$/,
    );
    if (officeThreadMessagesMatch !== null) {
      const listed = await client.listOfficeThreadMessages(
        officeThreadMessagesMatch[1]!,
        {
          limit: parseOptionalInt(searchParams.get("limit")),
          cursor: searchParams.get("cursor") ?? undefined,
        },
      );
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeThreadMatch = pathname.match(
      /^\/api\/v1\/office\/threads\/([^/]+)$/,
    );
    if (officeThreadMatch !== null) {
      const thread = await client.getOfficeThread(
        officeThreadMatch[1] as OfficeThreadId,
      );
      sendJson(
        response,
        200,
        thread.data,
        upstreamRequestIdHeaders(thread.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/threads") {
      const listed = await client.listOfficeThreads({
        limit: parseOptionalInt(searchParams.get("limit")),
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/inbox") {
      const listed = await client.listOfficeInbox({
        limit: parseOptionalInt(searchParams.get("limit")),
        cursor: searchParams.get("cursor") ?? undefined,
      });
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/workers") {
      const listed = await client.listOfficeWorkers();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeWorkerMatch = pathname.match(
      /^\/api\/v1\/office\/workers\/([^/]+)$/,
    );
    if (officeWorkerMatch !== null) {
      const worker = await client.getOfficeWorker(
        officeWorkerMatch[1] as OfficeWorkerId,
      );
      sendJson(
        response,
        200,
        worker.data,
        upstreamRequestIdHeaders(worker.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/roles") {
      const listed = await client.listOfficeRoles();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeRoleMatch = pathname.match(
      /^\/api\/v1\/office\/roles\/([^/]+)$/,
    );
    if (officeRoleMatch !== null) {
      const role = await client.getOfficeRole(officeRoleMatch[1] as RoleId);
      sendJson(
        response,
        200,
        role.data,
        upstreamRequestIdHeaders(role.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/teams") {
      const listed = await client.listOfficeTeams();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeTeamMembershipsMatch = pathname.match(
      /^\/api\/v1\/office\/teams\/([^/]+)\/memberships$/,
    );
    if (officeTeamMembershipsMatch !== null) {
      const memberships = await client.listTeamMemberships(
        officeTeamMembershipsMatch[1] as TeamId,
      );
      sendJson(
        response,
        200,
        memberships.data,
        upstreamRequestIdHeaders(memberships.requestId),
        deps.security,
      );
      return true;
    }

    const officeTeamMatch = pathname.match(
      /^\/api\/v1\/office\/teams\/([^/]+)$/,
    );
    if (officeTeamMatch !== null) {
      const team = await client.getOfficeTeam(officeTeamMatch[1] as TeamId);
      sendJson(
        response,
        200,
        team.data,
        upstreamRequestIdHeaders(team.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/goals") {
      const listed = await client.listOfficeGoals();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeGoalMatch = pathname.match(
      /^\/api\/v1\/office\/goals\/([^/]+)$/,
    );
    if (officeGoalMatch !== null) {
      const goal = await client.getOfficeGoal(officeGoalMatch[1] as GoalId);
      sendJson(
        response,
        200,
        goal.data,
        upstreamRequestIdHeaders(goal.requestId),
        deps.security,
      );
      return true;
    }

    if (pathname === "/api/v1/office/assignments") {
      const listed = await client.listOfficeAssignments();
      sendJson(
        response,
        200,
        listed.data,
        upstreamRequestIdHeaders(listed.requestId),
        deps.security,
      );
      return true;
    }

    const officeAssignmentMatch = pathname.match(
      /^\/api\/v1\/office\/assignments\/([^/]+)$/,
    );
    if (officeAssignmentMatch !== null) {
      const assignment = await client.getOfficeAssignment(
        officeAssignmentMatch[1] as AssignmentId,
      );
      sendJson(
        response,
        200,
        assignment.data,
        upstreamRequestIdHeaders(assignment.requestId),
        deps.security,
      );
      return true;
    }

    const artifactMatch = pathname.match(/^\/api\/v1\/artifacts\/([^/]+)$/);
    if (artifactMatch !== null) {
      const artifactId = parseConsoleArtifactId(artifactMatch[1] ?? "");
      if (artifactId === undefined) {
        sendJson(
          response,
          400,
          { error: "Invalid artifact id.", code: "invalid_request" },
          {},
          deps.security,
        );
        return true;
      }

      const artifact = await client.getArtifact(artifactId);
      sendJson(
        response,
        200,
        artifact.data,
        upstreamRequestIdHeaders(artifact.requestId),
        deps.security,
      );
      return true;
    }

    sendJson(
      response,
      404,
      { error: "Console API route not found." },
      {},
      deps.security,
    );
    return true;
  } catch (error) {
    forwardUpstreamErrorCookies(response, error);
    if (error instanceof ConsoleConfigurationError) {
      sendJson(
        response,
        503,
        { error: error.message, code: "console_not_configured" },
        {},
        deps.security,
      );
      return true;
    }
    const mapped = mapOsvaError(error);
    if (mapped.body.code === "request_too_large") {
      emitConsoleRequestTooLarge();
    }
    sendJson(
      response,
      mapped.status,
      mapped.body,
      upstreamRequestIdHeaders(mapped.requestId ?? mapped.body.requestId),
      deps.security,
    );
    return true;
  }
}

function browserAuthorizationPresent(request: IncomingMessage): boolean {
  const raw = request.headers.authorization;
  if (raw === undefined) {
    return false;
  }
  const value = typeof raw === "string" ? raw : raw[0];
  return (value?.trim().length ?? 0) > 0;
}

function forwardUpstreamErrorCookies(
  response: ServerResponse,
  error: unknown,
): void {
  if (error instanceof ConsoleUpstreamHttpError) {
    appendSessionSetCookieLines(response, error.setCookie);
  }
}

function parseOptionalInt(value: string | null): number | undefined {
  if (value === null || value.trim().length === 0) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function headerValue(headers: Headers, name: string): string | undefined {
  const value = headers.get(name);
  if (value === null || value.trim().length === 0) {
    return undefined;
  }
  return value;
}

async function readableStreamToText(
  body: ReadableStream<Uint8Array>,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value !== undefined) {
      text += decoder.decode(value, { stream: true });
    }
  }
  return text;
}
