import { randomUUID } from "node:crypto";
import type {
  BatchInferenceItemId,
  BatchInferenceJobId,
  WorkflowEventId,
} from "@osva-ai/contracts";
import {
  externalSecretAllowlistFromEnv,
  loadExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";
import {
  AesGcmCredentialEncryptor,
  loadCredentialMasterKey,
} from "@osva/adapters-credential-crypto";
import type { Server } from "node:http";
import {
  BullMqJobQueue,
  BullMqKnowledgeIndexQueue,
  isIgnorableValkeyTeardownError,
  ValkeyFixedWindowRateLimiter,
  type PingableJobQueue,
} from "@osva/adapters-bullmq";
import { PgVectorStore } from "@osva/adapters-vector-pgvector";
import {
  DeterministicEmbeddingProviderAdapter,
  EmbeddingGateway,
} from "@osva/embedding-gateway";
import { OpenAiCompatibleEmbeddingAdapter } from "@osva/adapters-embedding-openai-compatible";
import {
  createArtifactBlobStore,
  loadArtifactStorageConfig,
  resolveArtifactBlobStoreFromConfig,
} from "@osva/adapters-artifact-storage";
import {
  ARTIFACT_STORAGE_DRIVER_REGISTERED,
  type ArtifactBlobStore,
} from "@osva-ai/contracts";
import {
  createOpenTelemetryLifecycle,
  type OpenTelemetryLifecycle,
} from "@osva/adapters-opentelemetry";
import {
  BetterAuthHumanAuthenticationService,
  BetterAuthOperatorPasswordTokenService,
  createOsvaBetterAuth,
} from "@osva/adapters-auth";
import {
  createDatabase,
  PostgresAgentRepository,
  PostgresConnectorRepository,
  PostgresModelProfileRepository,
  PostgresModelConnectivityVerificationRepository,
  PostgresModelResourceLifecycle,
  PostgresModelProviderConnectionRepository,
  PostgresManagedCredentialRepository,
  PostgresToolRepository,
  PostgresRunRepository,
  PostgresRunCheckpointRepository,
  PostgresRunOperationJournalRepository,
  PostgresScheduleRepository,
  PostgresWorkflowRepository,
  PostgresWorkflowRunRepository,
  PostgresApprovalRequestRepository,
  PostgresWorkflowEventRepository,
  PostgresWorkflowEventWaitResolutionRepository,
  PostgresWorkflowWaitRepository,
  PostgresEvaluationSuiteRepository,
  PostgresEvaluationComparisonRepository,
  PostgresEvaluationComparisonPairwiseTaskRepository,
  PostgresEvaluationComparisonHumanReviewRepository,
  PostgresMemoryNamespaceRepository,
  PostgresArtifactRepository,
  PostgresBuilderPublicationRepository,
  PostgresKnowledgeRepository,
  PostgresOfficeRepository,
  PostgresOfficeCollaborationRepository,
  PostgresWorkspaceRepository,
  PostgresBatchInferenceJobRepository,
  PostgresWorkspaceBatchInferencePolicyRepository,
  PostgresInferenceRoutingPolicyRepository,
  PostgresInferenceBudgetPolicyRepository,
  PostgresInferenceBudgetAdmissionRepository,
  PostgresApiKeyRepository,
  PostgresIdentityLifecycleRepository,
  PostgresOrganizationMembershipRepository,
  PostgresSecurityAuditEventRepository,
  PostgresUserRepository,
  PostgresWorkspaceMembershipRepository,
  type Database,
} from "@osva/db";
import {
  createAgentApplication,
  createArtifactApplication,
  createConnectorApplication,
  createEvaluationApplication,
  createEvaluationRunApplication,
  createEvaluationComparisonApplication,
  createEvaluationSuiteApplication,
  createMemoryApplication,
  createModelProfileApplication,
  createBatchInferenceApplication,
  createInferenceRoutingApplication,
  createInferenceBudgetApplication,
  createModelProviderConnectionApplication,
  createRunApplication,
  createRunRecoveryApplication,
  createRunObservabilityApplication,
  createScheduleApplication,
  createToolApplication,
  createWorkflowApplication,
  createOfficeApplication,
  createOfficeCollaborationApplication,
  createKnowledgeApplication,
  KnowledgeRetriever,
  AuthenticateApiKey,
  createApiKeyApplication,
  IdentityApplication,
  ManagedCredentialApplication,
  ResolveManagedProviderCredential,
} from "@osva/domain";
import { PostgresEvaluationRepository } from "@osva/db";
import { createMcpClientPool } from "@osva/adapters-mcp-client";
import { readMcpRuntimePolicyFromEnv } from "./mcp-runtime-config.js";
import {
  ProcessEnvSecretResolver,
  applyHermeticExternalSecretGrants,
} from "@osva/adapters-runtime-http";
import { ModelGateway } from "@osva/model-gateway";
import {
  GenerateBuilderProposalFromNaturalLanguage,
  GetBuilderPublicationReceipt,
  GetWorkspaceBuilderCapabilityCatalog,
  PrepareBuilderPublication,
  PublishBuilderProposal,
  RefineBuilderProposalFromNaturalLanguage,
} from "@osva/domain/builder";
import {
  builderGenerationLimitsFromEnv,
  builderRefinementLimitsFromEnv,
} from "./builder-generation-limits-from-env.js";
import {
  CreateRun,
  IngestWorkflowEvent,
  LaunchAssignment,
  ReconcileAssignment,
  RecoverInterruptedRun,
} from "@osva/orchestration";

import { loadWebConfig, type WebConfig } from "./config.js";
import { logModelProviderConnectivityTestFailure } from "./model-provider-connectivity-log.js";
import { ModelProviderConnectionResolver } from "./model-provider-connection-resolver.js";
import { createWebApplication } from "./http.js";
import {
  composeLegacyModelProviders,
  modelProviderEnvApiKeys,
} from "./model-provider-wiring.js";
import { defaultHttpRateLimitContext } from "./http-rate-limit.js";
import { logError, logEvent } from "./log.js";
import { resolveHumanSessionPrincipal } from "./human-auth-http.js";
import { createWebSecurityServices } from "./web-security-services.js";
import { postgresAndValkeyReadinessCheck } from "./readiness.js";
import { closeHttpServer, listenHttpServer } from "./server.js";
import { loadKnowledgeEmbeddingDefaults } from "./knowledge-config.js";

async function stopValkeyBackedResource(
  step: string,
  stop: () => Promise<void>,
): Promise<void> {
  try {
    await stop();
  } catch (error) {
    if (isIgnorableValkeyTeardownError(error)) {
      logEvent("web.shutdown_warning", {
        step,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    logError(`web.shutdown_failed.${step}`, error);
    throw error;
  }
}

export interface WebProcess {
  readonly config: WebConfig;
  readonly server: Server;
  listen(): Promise<number>;
  stop(): Promise<void>;
}

export interface WebProcessDependencies {
  readonly telemetry?: OpenTelemetryLifecycle;
  readonly artifactBlobStore?: ArtifactBlobStore;
}

export function createWebProcess(
  env: NodeJS.ProcessEnv = process.env,
  databaseFactory: (connectionString: string) => Database = (
    connectionString,
  ) => createDatabase({ connectionString }),
  queueFactory?: (valkeyUrl: string) => PingableJobQueue,
  dependencies: WebProcessDependencies = {},
): WebProcess {
  env = applyHermeticExternalSecretGrants(env);
  const config = loadWebConfig(env);
  const artifactStorage = loadArtifactStorageConfig(env);
  const telemetryLifecycle =
    dependencies.telemetry ??
    createOpenTelemetryLifecycle(env, { defaultServiceName: "osva-web" });
  const instrumentation = telemetryLifecycle.instrumentation;
  const database = databaseFactory(config.databaseUrl);
  const createQueue =
    queueFactory ??
    ((valkeyUrl: string) =>
      new BullMqJobQueue({ url: valkeyUrl, instrumentation }));
  const queue = createQueue(config.valkeyUrl);
  const rateLimiter = new ValkeyFixedWindowRateLimiter({
    url: config.valkeyUrl,
  });
  const knowledgeIndexQueue = new BullMqKnowledgeIndexQueue({
    url: config.valkeyUrl,
  });
  const agents = new PostgresAgentRepository(database);
  const workspaces = new PostgresWorkspaceRepository(database);
  const apiKeys = new PostgresApiKeyRepository(database);
  const modelProfiles = new PostgresModelProfileRepository(database);
  const modelConnectivityVerifications =
    new PostgresModelConnectivityVerificationRepository(database);
  const modelProviderConnections =
    new PostgresModelProviderConnectionRepository(database);
  const modelResourceLifecycle = new PostgresModelResourceLifecycle(database);
  const batchInferenceJobs = new PostgresBatchInferenceJobRepository(database);
  const batchInferencePolicies =
    new PostgresWorkspaceBatchInferencePolicyRepository(database);
  const inferenceRoutingPolicies = new PostgresInferenceRoutingPolicyRepository(
    database,
  );
  const inferenceBudgetPolicies = new PostgresInferenceBudgetPolicyRepository(
    database,
  );
  const inferenceBudgetAdmission =
    new PostgresInferenceBudgetAdmissionRepository(database);
  const legacyModelProviders = composeLegacyModelProviders(env);
  const clock = { now: () => new Date() };
  const ids = { createId: () => randomUUID() };
  const identitySecurityAuditEvents = new PostgresSecurityAuditEventRepository(
    database,
  );
  const managedCredentialRepository = new PostgresManagedCredentialRepository(
    database,
  );
  const credentialMasterKey = loadCredentialMasterKey(env);
  const credentialEncryptor =
    credentialMasterKey === undefined
      ? undefined
      : new AesGcmCredentialEncryptor(credentialMasterKey);
  const externalSecretAllowlist = externalSecretAllowlistFromEnv(env);
  const externalSecretAuthorization = loadExternalSecretAuthorization(env);
  const resolveManagedProviderCredential = new ResolveManagedProviderCredential(
    {
      credentials: managedCredentialRepository,
      encryptor: credentialEncryptor,
      securityAuditEvents: identitySecurityAuditEvents,
      clock,
      ids,
    },
  );
  const managedCredentials = new ManagedCredentialApplication({
    credentials: managedCredentialRepository,
    encryptor: credentialEncryptor,
    securityAuditEvents: identitySecurityAuditEvents,
    clock,
    ids,
  });
  const modelProviderConnectionResolver = new ModelProviderConnectionResolver({
    connections: modelProviderConnections,
    modelProfiles,
    secretResolver: new ProcessEnvSecretResolver(env),
    legacyProviders: legacyModelProviders,
    policy: { envApiKeys: modelProviderEnvApiKeys(env) },
    managedCredentials: resolveManagedProviderCredential,
    externalSecretAllowlist,
    externalSecretAuthorization,
  });
  const tools = new PostgresToolRepository(database);
  const modelGateway = new ModelGateway({
    modelProfiles,
    providers: legacyModelProviders,
    connectionResolver: modelProviderConnectionResolver,
  });
  const generateBuilderProposal =
    new GenerateBuilderProposalFromNaturalLanguage({
      workspaces,
      agents,
      modelProfiles,
      tools,
      modelGateway,
      limits: builderGenerationLimitsFromEnv(env),
    });
  const refineBuilderProposal = new RefineBuilderProposalFromNaturalLanguage({
    workspaces,
    agents,
    modelProfiles,
    tools,
    modelGateway,
    limits: builderRefinementLimitsFromEnv(env),
  });
  const getWorkspaceBuilderCapabilityCatalog =
    new GetWorkspaceBuilderCapabilityCatalog({
      workspaces,
      agents,
      modelProfiles,
      tools,
    });
  const connectors = new PostgresConnectorRepository(database);
  const runs = new PostgresRunRepository(database);
  const scheduleRepository = new PostgresScheduleRepository(database);
  const workflowRepository = new PostgresWorkflowRepository(database);
  const workflowRunRepository = new PostgresWorkflowRunRepository(database);
  const approvalRequestRepository = new PostgresApprovalRequestRepository(
    database,
  );
  const workflowWaitRepository = new PostgresWorkflowWaitRepository(database);
  const workflowEventRepository = new PostgresWorkflowEventRepository(database);
  const workflowEventWaitResolution =
    new PostgresWorkflowEventWaitResolutionRepository(database);
  const ingestWorkflowEvent = new IngestWorkflowEvent({
    workflowEvents: workflowEventRepository,
    workflowWaits: workflowWaitRepository,
    eventWaitResolution: workflowEventWaitResolution,
  });
  const memoryNamespaces = new PostgresMemoryNamespaceRepository(database);
  const artifactsRepository = new PostgresArtifactRepository(database);
  const authenticateApiKey = new AuthenticateApiKey({ apiKeys, clock });
  const identityUsers = new PostgresUserRepository(database);
  const identityWorkspaceMemberships =
    new PostgresWorkspaceMembershipRepository(database);
  const identityWorkspaces = new PostgresWorkspaceRepository(database);
  const identityLifecycle = new PostgresIdentityLifecycleRepository(database);
  const identityOrganizationMemberships =
    new PostgresOrganizationMembershipRepository(database);
  const identityApplication = new IdentityApplication({
    users: identityUsers,
    workspaceMemberships: identityWorkspaceMemberships,
    workspaces: identityWorkspaces,
    lifecycle: identityLifecycle,
    organizationMemberships: identityOrganizationMemberships,
    clock,
    ids,
  });
  const osvaAuth = createOsvaBetterAuth({
    database,
    secret: config.authSecret,
    baseURL: config.authBaseUrl,
    trustedOrigins: config.authTrustedOrigins,
  });
  const humanAuthentication = new BetterAuthHumanAuthenticationService({
    auth: osvaAuth,
    database,
    users: identityUsers,
  });
  const passwordTokens = new BetterAuthOperatorPasswordTokenService({
    database,
    secret: config.authSecret,
    baseURL: config.authBaseUrl,
    trustedOrigins: config.authTrustedOrigins,
  });
  const humanAuthServices = {
    auth: osvaAuth,
    humanAuthentication,
    identity: identityApplication,
    users: identityUsers,
    workspaces: identityWorkspaces,
    workspaceMemberships: identityWorkspaceMemberships,
    securityAuditEvents: identitySecurityAuditEvents,
    passwordTokens,
    setupCompleteRedirectUrl: `${config.authBaseUrl}/v1/auth/setup/complete`,
    trustedOrigins: config.authTrustedOrigins,
  } as const;
  const apiKeyApplication = createApiKeyApplication({
    apiKeys,
    workspaces,
    clock,
    ids,
  });
  const knowledgeRepository = new PostgresKnowledgeRepository(database);
  const builderPublications = new PostgresBuilderPublicationRepository(
    database,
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
  const vectorStore = new PgVectorStore(database);
  const embeddingDefaults = loadKnowledgeEmbeddingDefaults({
    ...process.env,
    ...env,
  });
  const embeddingProviders: Record<
    string,
    DeterministicEmbeddingProviderAdapter | OpenAiCompatibleEmbeddingAdapter
  > = {
    DETERMINISTIC: new DeterministicEmbeddingProviderAdapter(),
  };
  const openAiKey = env.OSVA_KNOWLEDGE_EMBEDDING_API_KEY?.trim();
  if (openAiKey !== undefined && openAiKey.length > 0) {
    embeddingProviders.OPENAI_COMPATIBLE = new OpenAiCompatibleEmbeddingAdapter(
      {
        provider: "OPENAI_COMPATIBLE",
        apiKey: openAiKey,
        baseURL: env.OSVA_KNOWLEDGE_EMBEDDING_BASE_URL?.trim(),
      },
    );
  }
  const embeddingGateway = new EmbeddingGateway({
    providers: embeddingProviders,
  });
  const knowledgeApplication = createKnowledgeApplication({
    knowledge: knowledgeRepository,
    artifacts: artifactsRepository,
    workspaces,
    indexQueue: knowledgeIndexQueue,
    embeddingDefaults,
    clock,
    ids,
  });
  const knowledgeRetriever = new KnowledgeRetriever({
    knowledge: knowledgeRepository,
    embeddings: embeddingGateway,
    vectorStore,
  });
  const needsAsyncArtifactBlobStore =
    dependencies.artifactBlobStore === undefined &&
    artifactStorage.driver === ARTIFACT_STORAGE_DRIVER_REGISTERED;

  const evaluationSuites = new PostgresEvaluationSuiteRepository(database);
  const evaluationComparisons = new PostgresEvaluationComparisonRepository(
    database,
  );
  const evaluationComparisonPairwiseTasks =
    new PostgresEvaluationComparisonPairwiseTaskRepository(database);
  const evaluationComparisonHumanReviews =
    new PostgresEvaluationComparisonHumanReviewRepository(database);
  const officeRepository = new PostgresOfficeRepository(database);
  const officeCollaborationRepository =
    new PostgresOfficeCollaborationRepository(database);
  const runCheckpoints = new PostgresRunCheckpointRepository(database);
  const runOperationJournal = new PostgresRunOperationJournalRepository(
    database,
  );
  const createRun = new CreateRun({
    runs,
    agents,
    queue,
    instrumentation,
  });
  const recoverInterruptedRun = new RecoverInterruptedRun({
    runs,
    queue,
    checkpoints: runCheckpoints,
    operationJournal: runOperationJournal,
  });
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
    instrumentation,
  });
  const mcpRuntimePolicy = readMcpRuntimePolicyFromEnv(env);
  const mcpClientPool = createMcpClientPool({
    secretResolver: new ProcessEnvSecretResolver(env),
    stdioConnectorsEnabled: mcpRuntimePolicy.stdioConnectorsEnabled,
    allowPrivateNetworks: mcpRuntimePolicy.allowPrivateNetworks,
  });
  const createWebServer = (artifactBlobStore: ArtifactBlobStore): Server =>
    createWebApplication({
      readinessCheck: postgresAndValkeyReadinessCheck(database, queue),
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
        lifecycle: modelResourceLifecycle,
        securityAuditEvents: identitySecurityAuditEvents,
        connectivityVerifications: modelConnectivityVerifications,
        managedCredentials: managedCredentialRepository,
      }),
      providerModelDiscovery: modelProviderConnectionResolver,
      modelProviderConnections: createModelProviderConnectionApplication({
        connections: modelProviderConnections,
        modelProfiles,
        workspaces,
        tester: {
          test: async (input) => {
            const result =
              await modelProviderConnectionResolver.testConnection(input);
            if (result.status === "FAILED") {
              logModelProviderConnectivityTestFailure({
                provider: input.connection.provider,
                model: input.model,
                connectionVersionId: input.version.id,
                code: result.code,
                diagnostics: result.verificationDiagnostics,
              });
            }
            return result;
          },
        },
        clock,
        ids,
        managedCredentials: managedCredentialRepository,
        externalSecretAllowlist,
        externalSecretAuthorization,
        lifecycle: modelResourceLifecycle,
        securityAuditEvents: identitySecurityAuditEvents,
        connectivityVerifications: modelConnectivityVerifications,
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
        logger: {
          info: (message, fields) => logEvent(message, fields),
          warn: (message, fields) => logEvent(message, fields),
        },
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
        securityAuditEvents: identitySecurityAuditEvents,
        clock,
        ids,
      },
      runs: {
        runs: createRunApplication({ runs }),
        createRun,
        clock,
        ids,
      },
      runLiveStream: {
        enabled: config.runLiveStreamEnabled,
        valkeyUrl: config.valkeyUrl,
        runs: createRunApplication({ runs }),
      },
      runRecovery: {
        recovery: createRunRecoveryApplication({
          runs,
          checkpoints: runCheckpoints,
          operationJournal: runOperationJournal,
        }),
        recoverInterruptedRun,
        clock,
        ids,
      },
      runObservability: {
        observability: createRunObservabilityApplication({ runs }),
        evaluations: createEvaluationApplication({
          runs,
          evaluations: new PostgresEvaluationRepository(database),
          clock,
          ids,
        }),
      },
      schedules: {
        schedules: createScheduleApplication({
          schedules: scheduleRepository,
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
          createWorkflowEventId: () => randomUUID() as WorkflowEventId,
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
          workspaceMemberships: identityWorkspaceMemberships,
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
      apiKeys: apiKeyApplication,
      batchInference: {
        batchInference: createBatchInferenceApplication({
          jobs: batchInferenceJobs,
          batchPolicies: batchInferencePolicies,
          modelProfiles,
          modelProviderConnections,
          clock,
          ids: {
            createJobId: () => randomUUID() as BatchInferenceJobId,
            createItemId: () => randomUUID() as BatchInferenceItemId,
          },
        }),
        ids: {
          createJobId: () => randomUUID() as BatchInferenceJobId,
          createItemId: () => randomUUID() as BatchInferenceItemId,
        },
      },
      inferenceRouting: {
        inferenceRouting: createInferenceRoutingApplication({
          routing: inferenceRoutingPolicies,
          clock,
          ids: {
            createPolicyId: () =>
              randomUUID() as import("@osva-ai/contracts").InferenceRoutingPolicyId,
            createPolicyVersionId: () =>
              randomUUID() as import("@osva-ai/contracts").InferenceRoutingPolicyVersionId,
            createDecisionId: () =>
              randomUUID() as import("@osva-ai/contracts").InferenceRoutingDecisionId,
          },
        }),
        ids: {
          createPolicyId: () =>
            randomUUID() as import("@osva-ai/contracts").InferenceRoutingPolicyId,
          createPolicyVersionId: () =>
            randomUUID() as import("@osva-ai/contracts").InferenceRoutingPolicyVersionId,
        },
      },
      inferenceBudget: {
        inferenceBudget: createInferenceBudgetApplication({
          policies: inferenceBudgetPolicies,
          periodLedger: inferenceBudgetAdmission,
          clock,
          ids: {
            createPolicyId: () =>
              randomUUID() as import("@osva-ai/contracts").InferenceBudgetPolicyId,
            createPolicyVersionId: () =>
              randomUUID() as import("@osva-ai/contracts").InferenceBudgetPolicyVersionId,
          },
          activationMutationsEnabled: config.inferenceBudgetActivationEnabled,
          securityAuditIds: {
            createId: () =>
              randomUUID() as import("@osva-ai/contracts").SecurityAuditEventId,
          },
        }),
        ids: {
          createPolicyId: () =>
            randomUUID() as import("@osva-ai/contracts").InferenceBudgetPolicyId,
          createPolicyVersionId: () =>
            randomUUID() as import("@osva-ai/contracts").InferenceBudgetPolicyVersionId,
        },
      },
      humanAuth: humanAuthServices,
      security: {
        ...createWebSecurityServices(authenticateApiKey),
        authenticateHumanSession: (request) =>
          resolveHumanSessionPrincipal(request, humanAuthServices),
      },
      instrumentation,
      logEvent,
      rateLimit: defaultHttpRateLimitContext(rateLimiter, {
        trustedProxies: config.trustedProxies,
        unauthenticatedPerMinute: config.unauthenticatedRateLimitPerMinute,
        authenticatedPerMinute: config.authenticatedRateLimitPerMinute,
      }),
    });

  let server: Server | undefined;
  if (dependencies.artifactBlobStore !== undefined) {
    server = createWebServer(dependencies.artifactBlobStore);
  } else if (!needsAsyncArtifactBlobStore) {
    server = createWebServer(createArtifactBlobStore(artifactStorage));
  }

  let stopping: Promise<void> | undefined;

  return {
    config,
    get server(): Server {
      if (server === undefined) {
        throw new Error(
          "Web server is not initialized until listen() when OSVA_ARTIFACT_STORAGE_DRIVER=registered.",
        );
      }
      return server;
    },
    async listen() {
      if (server === undefined) {
        const artifactBlobStore =
          await resolveArtifactBlobStoreFromConfig(artifactStorage);
        server = createWebServer(artifactBlobStore);
      }
      const port = await listenHttpServer(server, config.host, config.port);
      logEvent("web.listening", { host: config.host, port });
      return port;
    },
    stop() {
      if (stopping) {
        return stopping;
      }

      stopping = (async () => {
        logEvent("web.shutting_down");
        await stopValkeyBackedResource("knowledge_index_queue", () =>
          knowledgeIndexQueue.stop(),
        );
        if (server !== undefined) {
          await closeHttpServer(server);
        }
        await stopValkeyBackedResource("execution_queue", () =>
          queue.shutdown(),
        );
        await stopValkeyBackedResource("rate_limiter", () =>
          rateLimiter.close(),
        );
        await database.close();
        await telemetryLifecycle.shutdown();
        logEvent("web.shutdown_complete");
      })();

      return stopping;
    },
  };
}
