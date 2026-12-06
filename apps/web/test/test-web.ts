import { randomUUID } from "node:crypto";
import { AesGcmCredentialEncryptor } from "@osva/adapters-credential-crypto";
import type {
  SecretResolver,
  WorkflowEventId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  EXTERNAL_SECRET_GRANTS_ENV,
  HERMETIC_VITEST_EXTERNAL_SECRET_GRANTS_JSON,
  loadExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";
import {
  createArtifactBlobStore,
  loadArtifactStorageConfig,
} from "@osva/adapters-artifact-storage";
import {
  MemoryApiKeyRepository,
  MemoryAgentRepository,
  MemoryConnectorRepository,
  MemoryEvaluationRepository,
  MemoryJobQueue,
  MemoryModelProfileRepository,
  MemoryModelProviderConnectionRepository,
  MemoryManagedCredentialRepository,
  MemorySecretResolver,
  MemoryToolRepository,
  MemoryRunRepository,
  MemoryRunCheckpointRepository,
  MemoryRunOperationJournalRepository,
  MemoryScheduleRepository,
  MemoryWorkflowRepository,
  MemoryWorkflowRunRepository,
  MemoryApprovalRequestRepository,
  MemoryWorkflowEventRepository,
  MemoryWorkflowEventWaitResolutionRepository,
  MemoryWorkflowWaitRepository,
  MemoryEvaluationSuiteRepository,
  MemoryEvaluationComparisonRepository,
  MemoryEvaluationComparisonPairwiseTaskRepository,
  MemoryEvaluationComparisonHumanReviewRepository,
  MemoryMemoryNamespaceRepository,
  MemoryArtifactRepository,
  MemoryOfficeRepository,
  MemoryOfficeCollaborationRepository,
  MemoryWorkspaceRepository,
} from "@osva/adapters-memory";
import {
  Workspace,
  createAgentApplication,
  createArtifactApplication,
  createConnectorApplication,
  createEvaluationApplication,
  createEvaluationRunApplication,
  createEvaluationComparisonApplication,
  createEvaluationSuiteApplication,
  createKnowledgeApplication,
  createMemoryApplication,
  createModelProfileApplication,
  createModelProviderConnectionApplication,
  ManagedCredentialApplication,
  createRunApplication,
  createRunRecoveryApplication,
  createRunObservabilityApplication,
  createScheduleApplication,
  createToolApplication,
  createWorkflowApplication,
  createOfficeApplication,
  createOfficeCollaborationApplication,
  AuthenticateApiKey,
  KnowledgeRetriever,
  createApiKeyApplication,
  createBatchInferenceApplication,
  createInferenceRoutingApplication,
  createInferenceBudgetApplication,
} from "@osva/domain";
import {
  GenerateBuilderProposalFromNaturalLanguage,
  GetBuilderPublicationReceipt,
  GetWorkspaceBuilderCapabilityCatalog,
  PrepareBuilderPublication,
  PublishBuilderProposal,
  RefineBuilderProposalFromNaturalLanguage,
  type BuilderGenerationModelGatewayPort,
} from "@osva/domain/builder";
import { MemoryBuilderPublicationRepository } from "./support/memory-builder-publication-repository.js";
import {
  MemoryBatchInferenceJobRepository,
  MemoryWorkspaceBatchInferencePolicyRepository,
} from "./support/memory-batch-inference-repository.js";
import { MemoryInferenceRoutingPolicyRepository } from "./support/memory-inference-routing-repository.js";
import { MemoryInferenceBudgetPolicyRepository } from "./support/memory-inference-budget-policy-repository.js";
import { MemoryInferenceBudgetPeriodLedgerRepository } from "./support/memory-inference-budget-period-ledger.js";
import {
  CreateRun,
  IngestWorkflowEvent,
  LaunchAssignment,
  ReconcileAssignment,
  RecoverInterruptedRun,
} from "@osva/orchestration";

import { createMcpClientPool } from "@osva/adapters-mcp-client";
import os from "node:os";
import path from "node:path";

import { TestMemoryKnowledgeRepository } from "./support/memory-knowledge-repository.js";

import { createWebApplication } from "../src/http.js";
import type { RunHttpServices } from "../src/run-http.js";
import {
  createTestWebSecurityServices,
  seedTestApiKey,
} from "../src/test-security.js";

export const TEST_NOW = new Date("2026-01-15T12:00:00.000Z");

export {
  authorizationHeader,
  seedTestApiKey,
  type TestApiKeyRecord,
} from "../src/test-security.js";

export async function createTestWebApplication(options?: {
  readonly readinessCheck?: () => Promise<
    boolean | import("@osva/db").DependencyReadinessSnapshot
  >;
  readonly workspaceId?: WorkspaceId;
  readonly idPrefix?: string;
  readonly secrets?: Readonly<Record<string, string>>;
  readonly stdioConnectorsEnabled?: boolean;
  readonly secretResolver?: SecretResolver;
  readonly rateLimit?: import("../src/http-rate-limit.js").HttpRateLimitContext;
  readonly humanAuth?: import("../src/human-auth-http.js").HumanAuthHttpServices;
  readonly authenticateHumanSession?: import("../src/http-security.js").WebSecurityServices["authenticateHumanSession"];
  readonly instrumentation?: import("@osva/observability").OsvaInstrumentation;
  readonly logEvent?: (
    event: string,
    fields?: Readonly<Record<string, unknown>>,
  ) => void;
  readonly securityAuditEvents?: import("@osva/domain").SecurityAuditEventRepository;
}) {
  const workspaces = new MemoryWorkspaceRepository();
  const agents = new MemoryAgentRepository();
  const modelProfiles = new MemoryModelProfileRepository();
  const modelProviderConnections =
    new MemoryModelProviderConnectionRepository();
  const connectors = new MemoryConnectorRepository();
  const tools = new MemoryToolRepository();
  const runs = new MemoryRunRepository();
  const runCheckpoints = new MemoryRunCheckpointRepository();
  const runOperationJournal = new MemoryRunOperationJournalRepository();
  const schedules = new MemoryScheduleRepository();
  const workflowRepository = new MemoryWorkflowRepository();
  const workflowRunRepository = new MemoryWorkflowRunRepository();
  const approvalRequestRepository = new MemoryApprovalRequestRepository();
  const workflowEventRepository = new MemoryWorkflowEventRepository();
  const workflowWaitRepository = new MemoryWorkflowWaitRepository(
    workflowEventRepository,
    workflowRunRepository,
  );
  const workflowEventWaitResolution =
    new MemoryWorkflowEventWaitResolutionRepository(
      workflowWaitRepository,
      workflowEventRepository,
      workflowRunRepository,
    );
  let workflowEventIdCounter = 0;
  const ingestWorkflowEvent = new IngestWorkflowEvent({
    workflowEvents: workflowEventRepository,
    workflowWaits: workflowWaitRepository,
    eventWaitResolution: workflowEventWaitResolution,
  });
  const memoryNamespaces = new MemoryMemoryNamespaceRepository();
  const artifactsRepository = new MemoryArtifactRepository();
  const artifactStorage = loadArtifactStorageConfig({
    OSVA_ARTIFACT_FILESYSTEM_ROOT: path.join(
      os.tmpdir(),
      `osva-artifacts-test-${String(process.pid)}`,
    ),
  });
  const artifactBlobStore = createArtifactBlobStore(artifactStorage);
  const evaluationSuites = new MemoryEvaluationSuiteRepository();
  const evaluationComparisons = new MemoryEvaluationComparisonRepository();
  const evaluationComparisonPairwiseTasks =
    new MemoryEvaluationComparisonPairwiseTaskRepository();
  const evaluationComparisonHumanReviews =
    new MemoryEvaluationComparisonHumanReviewRepository();
  const officeRepository = new MemoryOfficeRepository();
  const officeCollaborationRepository =
    new MemoryOfficeCollaborationRepository();
  const queue = new MemoryJobQueue();
  const clock = { now: () => TEST_NOW };
  let counter = 0;
  const prefix = options?.idPrefix ?? "id";
  const ids = {
    createId() {
      counter += 1;
      return `${prefix}-${String(counter)}`;
    },
  };

  const workspaceId =
    options?.workspaceId ?? (`ws-test-${String(process.pid)}` as WorkspaceId);
  await workspaces.save(
    Workspace.create({
      id: workspaceId,
      name: "Workspace",
      createdAt: TEST_NOW,
    }),
  );

  const apiKeys = new MemoryApiKeyRepository();
  const testApiKey = await seedTestApiKey({
    apiKeys,
    workspaceId,
    now: TEST_NOW,
  });
  const authenticateApiKey = new AuthenticateApiKey({
    apiKeys,
    clock: { now: () => TEST_NOW },
  });
  const security = {
    ...createTestWebSecurityServices(authenticateApiKey),
    ...(options?.authenticateHumanSession === undefined
      ? {}
      : { authenticateHumanSession: options.authenticateHumanSession }),
  };

  const createRun = new CreateRun({ runs, agents, queue });
  const reconcileAssignment = new ReconcileAssignment({
    office: officeRepository,
    runs,
    workflowRuns: workflowRunRepository,
  });
  const launchAssignment = new LaunchAssignment({
    office: officeRepository,
    agents,
    workflows: workflowRepository,
    workflowRuns: workflowRunRepository,
    runs,
    createRun,
    reconcileAssignment,
  });
  const runServices: RunHttpServices = {
    runs: createRunApplication({ runs }),
    createRun,
    clock,
    ids,
  };

  const stdioConnectorsEnabled = options?.stdioConnectorsEnabled ?? true;
  const secretResolver =
    options?.secretResolver ?? new MemorySecretResolver(options?.secrets ?? {});
  const mcpClientPool = createMcpClientPool({
    secretResolver,
    stdioConnectorsEnabled,
    allowPrivateNetworks: true,
  });
  const mcpRuntimePolicy = { stdioConnectorsEnabled };

  const knowledgeRepository = new TestMemoryKnowledgeRepository();
  const embeddingDefaults = {
    provider: "DETERMINISTIC",
    model: "test",
    dimensions: 8,
  };
  const knowledgeApplication = createKnowledgeApplication({
    knowledge: knowledgeRepository,
    artifacts: artifactsRepository,
    workspaces,
    indexQueue: {
      enqueue: async () => undefined,
      start: async () => undefined,
      stop: async () => undefined,
    },
    embeddingDefaults,
    clock,
    ids,
  });
  const knowledgeRetriever = new KnowledgeRetriever({
    knowledge: knowledgeRepository,
    embeddings: {
      embed: async () => ({ vectors: [] }),
    } as never,
    vectorStore: {
      search: async () => [],
    } as never,
  });

  const builderModelGateway: BuilderGenerationModelGatewayPort = {
    async generateCompletion() {
      throw new Error("test web: builder model gateway not configured");
    },
  };
  const generateBuilderProposal =
    new GenerateBuilderProposalFromNaturalLanguage({
      workspaces,
      agents,
      modelProfiles,
      tools,
      modelGateway: builderModelGateway,
    });
  const refineBuilderProposal = new RefineBuilderProposalFromNaturalLanguage({
    workspaces,
    agents,
    modelProfiles,
    tools,
    modelGateway: builderModelGateway,
  });
  const getWorkspaceBuilderCapabilityCatalog =
    new GetWorkspaceBuilderCapabilityCatalog({
      workspaces,
      agents,
      modelProfiles,
      tools,
    });
  const builderPublications = new MemoryBuilderPublicationRepository(
    agents,
    workflowRepository,
  );
  const prepareBuilderPublication = new PrepareBuilderPublication({
    getCatalog: getWorkspaceBuilderCapabilityCatalog,
    agents,
    workflows: workflowRepository,
  });
  const publishBuilderProposal = new PublishBuilderProposal({
    getCatalog: getWorkspaceBuilderCapabilityCatalog,
    agents,
    workflows: workflowRepository,
    workspaces,
    modelProfiles,
    tools,
    memoryNamespaces,
    knowledge: knowledgeRepository,
    publications: builderPublications,
    clock,
    ids,
  });
  const getBuilderPublicationReceipt = new GetBuilderPublicationReceipt(
    builderPublications,
  );
  const batchInferenceJobs = new MemoryBatchInferenceJobRepository();
  const batchInferencePolicies =
    new MemoryWorkspaceBatchInferencePolicyRepository();
  const inferenceRoutingPolicies = new MemoryInferenceRoutingPolicyRepository();
  const inferenceBudgetPolicies = new MemoryInferenceBudgetPolicyRepository();
  const inferenceBudgetPeriodLedgers =
    new MemoryInferenceBudgetPeriodLedgerRepository();
  let batchJobIdCounter = 0;
  let batchItemIdCounter = 0;
  let inferenceRoutingPolicyIdCounter = 0;
  let inferenceRoutingPolicyVersionIdCounter = 0;
  let inferenceBudgetPolicyIdCounter = 0;
  let inferenceBudgetPolicyVersionIdCounter = 0;
  const managedCredentialRepository = new MemoryManagedCredentialRepository();
  const managedCredentials = new ManagedCredentialApplication({
    credentials: managedCredentialRepository,
    encryptor: new AesGcmCredentialEncryptor({
      keyId: "test-1",
      key: Buffer.alloc(32, 7),
    }),
    securityAuditEvents: {
      async append() {},
      async listForWorkspace() {
        return [];
      },
    },
    clock,
    ids,
  });

  const server = createWebApplication({
    readinessCheck: options?.readinessCheck ?? (async () => true),
    agents: createAgentApplication({
      agents,
      workspaces,
      modelProfiles,
      tools,
      memoryNamespaces,
      knowledge: knowledgeRepository,
      clock,
      ids,
    }),
    modelProfiles: createModelProfileApplication({
      modelProfiles,
      modelProviderConnections,
      workspaces,
      clock,
      ids,
    }),
    modelProviderConnections: createModelProviderConnectionApplication({
      connections: modelProviderConnections,
      modelProfiles,
      workspaces,
      tester: {
        test: async () => ({
          status: "READY",
          checkedAt: TEST_NOW.toISOString(),
        }),
      },
      clock,
      ids,
      managedCredentials: managedCredentialRepository,
      externalSecretAuthorization: loadExternalSecretAuthorization({
        [EXTERNAL_SECRET_GRANTS_ENV]:
          HERMETIC_VITEST_EXTERNAL_SECRET_GRANTS_JSON,
      }),
    }),
    managedCredentials,
    tools: createToolApplication({
      tools,
      workspaces,
      clock,
      ids,
    }),
    connectors: createConnectorApplication({
      connectors,
      tools,
      workspaces,
      mcpClientPool,
      mcpRuntimePolicy,
      clock,
      ids,
    }),
    memory: createMemoryApplication({
      memoryNamespaces,
      workspaces,
      clock,
      ids,
    }),
    artifacts: createArtifactApplication({
      artifacts: artifactsRepository,
      blobStore: artifactBlobStore,
      workspaces,
      runs,
      maxBytes: artifactStorage.maxBytes,
      clock,
      ids,
    }),
    artifactMaxBytes: artifactStorage.maxBytes,
    evaluations: {
      suites: createEvaluationSuiteApplication({
        evaluationSuites,
        workspaces,
        clock,
        ids,
      }),
      runs: createEvaluationRunApplication({
        evaluationSuites,
        runs,
        agents,
        queue,
        clock,
        ids,
      }),
      comparisons: createEvaluationComparisonApplication({
        comparisons: evaluationComparisons,
        pairwiseTasks: evaluationComparisonPairwiseTasks,
        humanReviews: evaluationComparisonHumanReviews,
        evaluationSuites,
        runs,
        clock,
        ids,
      }),
      securityAuditEvents: options?.securityAuditEvents,
      clock,
      ids,
    },
    runs: runServices,
    runLiveStream: {
      enabled: false,
      valkeyUrl: "redis://127.0.0.1:6379",
      runs: runServices.runs,
    },
    runRecovery: {
      recovery: createRunRecoveryApplication({
        runs,
        checkpoints: runCheckpoints,
        operationJournal: runOperationJournal,
      }),
      recoverInterruptedRun: new RecoverInterruptedRun({
        runs,
        queue,
        checkpoints: runCheckpoints,
        operationJournal: runOperationJournal,
      }),
      clock,
      ids,
    },
    runObservability: {
      observability: createRunObservabilityApplication({ runs }),
      evaluations: createEvaluationApplication({
        runs,
        evaluations: new MemoryEvaluationRepository(),
        clock,
        ids,
      }),
    },
    schedules: {
      schedules: createScheduleApplication({
        schedules,
        agents,
        workspaces,
        clock,
        ids,
      }),
      clock,
      ids,
    },
    workflows: createWorkflowApplication({
      workflows: workflowRepository,
      workflowRuns: workflowRunRepository,
      approvalRequests: approvalRequestRepository,
      agents,
      workspaces,
      clock,
      ids,
    }),
    workflowEvents: {
      ingest: ingestWorkflowEvent,
      clock,
      ids: {
        createWorkflowEventId: () => {
          workflowEventIdCounter += 1;
          return `workflow-event-${String(workflowEventIdCounter)}` as WorkflowEventId;
        },
      },
    },
    office: {
      office: createOfficeApplication({
        office: officeRepository,
        workspaces,
        agents,
        workflows: workflowRepository,
        clock,
        ids,
      }),
      collaboration: createOfficeCollaborationApplication({
        collaboration: officeCollaborationRepository,
        office: officeRepository,
        workspaces,
        workspaceMemberships: {
          async save() {},
          async findById() {
            return null;
          },
          async findByWorkspaceAndUser() {
            return null;
          },
          async countByWorkspaceAndRole() {
            return 0;
          },
          async deleteById() {},
          async listByUserId() {
            return [];
          },
          async listByWorkspaceId() {
            return [];
          },
        },
        clock,
        ids,
      }),
      launchAssignment,
      reconcileAssignment,
      clock,
      ids,
    },
    knowledge: {
      knowledge: knowledgeApplication,
      retriever: knowledgeRetriever,
    },
    builder: {
      generateBuilderProposal,
      refineBuilderProposal,
      getWorkspaceBuilderCapabilityCatalog,
      prepareBuilderPublication,
      publishBuilderProposal,
      getBuilderPublicationReceipt,
    },
    batchInference: {
      batchInference: createBatchInferenceApplication({
        jobs: batchInferenceJobs,
        batchPolicies: batchInferencePolicies,
        modelProfiles,
        modelProviderConnections,
        clock,
        ids: {
          createJobId: () => {
            batchJobIdCounter += 1;
            return `batch-job-${String(batchJobIdCounter)}` as import("@osva-ai/contracts").BatchInferenceJobId;
          },
          createItemId: () => {
            batchItemIdCounter += 1;
            return `batch-item-${String(batchItemIdCounter)}` as import("@osva-ai/contracts").BatchInferenceItemId;
          },
        },
      }),
      ids: {
        createJobId: () => {
          batchJobIdCounter += 1;
          return `batch-job-${String(batchJobIdCounter)}` as import("@osva-ai/contracts").BatchInferenceJobId;
        },
        createItemId: () => {
          batchItemIdCounter += 1;
          return `batch-item-${String(batchItemIdCounter)}` as import("@osva-ai/contracts").BatchInferenceItemId;
        },
      },
    },
    inferenceRouting: {
      inferenceRouting: createInferenceRoutingApplication({
        routing: inferenceRoutingPolicies,
        clock,
        ids: {
          createPolicyId: () => {
            inferenceRoutingPolicyIdCounter += 1;
            return `irp-${String(inferenceRoutingPolicyIdCounter)}` as import("@osva-ai/contracts").InferenceRoutingPolicyId;
          },
          createPolicyVersionId: () => {
            inferenceRoutingPolicyVersionIdCounter += 1;
            return `irpv-${String(inferenceRoutingPolicyVersionIdCounter)}` as import("@osva-ai/contracts").InferenceRoutingPolicyVersionId;
          },
          createDecisionId: () =>
            `ird-test` as import("@osva-ai/contracts").InferenceRoutingDecisionId,
        },
      }),
      ids: {
        createPolicyId: () => {
          inferenceRoutingPolicyIdCounter += 1;
          return `irp-${String(inferenceRoutingPolicyIdCounter)}` as import("@osva-ai/contracts").InferenceRoutingPolicyId;
        },
        createPolicyVersionId: () => {
          inferenceRoutingPolicyVersionIdCounter += 1;
          return `irpv-${String(inferenceRoutingPolicyVersionIdCounter)}` as import("@osva-ai/contracts").InferenceRoutingPolicyVersionId;
        },
      },
    },
    inferenceBudget: {
      inferenceBudget: createInferenceBudgetApplication({
        policies: inferenceBudgetPolicies,
        periodLedger: inferenceBudgetPeriodLedgers,
        clock,
        ids: {
          createPolicyId: () => {
            inferenceBudgetPolicyIdCounter += 1;
            return `ibp-${String(inferenceBudgetPolicyIdCounter)}` as import("@osva-ai/contracts").InferenceBudgetPolicyId;
          },
          createPolicyVersionId: () => {
            inferenceBudgetPolicyVersionIdCounter += 1;
            return `ibpv-${String(inferenceBudgetPolicyVersionIdCounter)}` as import("@osva-ai/contracts").InferenceBudgetPolicyVersionId;
          },
        },
        activationMutationsEnabled: false,
        securityAuditIds: {
          createId: () =>
            randomUUID() as import("@osva-ai/contracts").SecurityAuditEventId,
        },
      }),
      ids: {
        createPolicyId: () => {
          inferenceBudgetPolicyIdCounter += 1;
          return `ibp-${String(inferenceBudgetPolicyIdCounter)}` as import("@osva-ai/contracts").InferenceBudgetPolicyId;
        },
        createPolicyVersionId: () => {
          inferenceBudgetPolicyVersionIdCounter += 1;
          return `ibpv-${String(inferenceBudgetPolicyVersionIdCounter)}` as import("@osva-ai/contracts").InferenceBudgetPolicyVersionId;
        },
      },
    },
    apiKeys: createApiKeyApplication({
      apiKeys,
      workspaces,
      clock,
      ids,
    }),
    security,
    humanAuth: options?.humanAuth,
    rateLimit: options?.rateLimit,
    instrumentation: options?.instrumentation,
    logEvent: options?.logEvent,
  });

  return {
    server,
    workspaceId,
    testApiKey,
    apiKeys,
    workspaces,
    agents,
    modelProfiles,
    tools,
    connectors,
    runs,
    runCheckpoints,
    runOperationJournal,
    schedules,
    workflows: workflowRepository,
    workflowRuns: workflowRunRepository,
    approvalRequests: approvalRequestRepository,
    workflowEvents: workflowEventRepository,
    workflowWaits: workflowWaitRepository,
    knowledgeRepository,
    memoryNamespaces,
    artifactsRepository,
    evaluationSuites,
    evaluationComparisons,
    evaluationComparisonPairwiseTasks,
    evaluationComparisonHumanReviews,
    office: officeRepository,
    queue,
  };
}
