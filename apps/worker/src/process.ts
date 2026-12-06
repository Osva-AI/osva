import { randomUUID } from "node:crypto";
import { hostname } from "node:os";

import { BullMqJobQueue, type PingableJobQueue } from "@osva/adapters-bullmq";
import {
  createOpenTelemetryLifecycle,
  type OpenTelemetryLifecycle,
} from "@osva/adapters-opentelemetry";
import { createMcpClientPool } from "@osva/adapters-mcp-client";
import {
  AnthropicProviderAdapter,
  type AnthropicProviderAdapterOptions,
} from "@osva/adapters-model-anthropic";
import {
  GeminiProviderAdapter,
  type GeminiProviderAdapterOptions,
} from "@osva/adapters-model-gemini";
import {
  OpenAIProviderAdapter,
  type OpenAIProviderAdapterOptions,
} from "@osva/adapters-model-openai";
import type { ModelProvider } from "@osva-ai/contracts";
import {
  loadArtifactStorageConfig,
  resolveArtifactBlobStoreFromConfig,
} from "@osva/adapters-artifact-storage";
import {
  ProcessEnvSecretResolver,
  applyHermeticExternalSecretGrants,
  RuntimeCapabilityBridge,
  RuntimeExecutionBootstrapStore,
  createArtifactCapabilityRawHandler,
  resolveRuntimeCapabilityListenHost,
  startRuntimeCapabilityServer,
  type RuntimeCapabilityServer,
} from "@osva/adapters-runtime-http";
import { ValkeyRunLiveStreamPublisher } from "@osva/adapters-run-live-stream-valkey";
import {
  assertTrustedTypeScriptRuntimeReady,
  TrustedTypeScriptRuntimeAdapter,
} from "@osva/adapters-runtime-typescript";
import type { RuntimeAdapter } from "@osva-ai/contracts";
import {
  externalSecretAllowlistFromEnv,
  loadExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";
import {
  AesGcmCredentialEncryptor,
  loadCredentialMasterKey,
} from "@osva/adapters-credential-crypto";
import {
  assertPostgresAndValkeyReady,
  checkDatabaseConnection,
  createDatabase,
  startProcessProbeServer,
  type ProcessProbeServer,
  PostgresAgentRepository,
  PostgresConnectorRepository,
  PostgresEvaluationSuiteRepository,
  PostgresEvaluationJudgeTaskRepository,
  PostgresEvaluationComparisonRepository,
  PostgresEvaluationComparisonPairwiseTaskRepository,
  PostgresEvaluationComparisonHumanReviewRepository,
  PostgresMemoryNamespaceRepository,
  PostgresModelProfileRepository,
  PostgresModelProviderConnectionRepository,
  PostgresManagedCredentialRepository,
  PostgresSecurityAuditEventRepository,
  PostgresKnowledgeRepository,
  PostgresToolRepository,
  PostgresRunRepository,
  PostgresRunCheckpointRepository,
  PostgresRunOperationJournalRepository,
  PostgresArtifactRepository,
  PostgresWorkspaceRepository,
  PostgresWorkspaceInferenceCachePolicyRepository,
  PostgresInferenceRoutingPolicyRepository,
  PostgresInferenceBudgetAdmissionRepository,
  PostgresInferenceBudgetOrdinalRepository,
  PostgresInferenceBudgetPolicyRepository,
  PostgresInferenceBudgetRecoveryRepository,
  type Database,
} from "@osva/db";
import { PgVectorStore } from "@osva/adapters-vector-pgvector";
import { OpenAiCompatibleEmbeddingAdapter } from "@osva/adapters-embedding-openai-compatible";
import type {
  ArtifactBlobStore,
  ArtifactId,
  ExecutionRequest,
  JsonObject,
  KnowledgeSearchRequestV1,
  MemoryAuthorization,
  MemoryListRequest,
} from "@osva-ai/contracts";
import {
  KnowledgeRetriever,
  RuntimeKnowledgeGateway,
  createArtifactApplication,
  createEvaluationRunApplication,
  createRuntimeArtifactApplication,
  ProcessEvaluationJudgeTasks,
  ProcessEvaluationComparisonPairwiseTasks,
  mergeTrustedInferenceResponseCachePolicy,
  mergeTrustedInferenceRoutingPolicy,
  mergeTrustedInferenceBudgetRuntimePolicy,
  InferenceRoutingCircuitBreakerStore,
  InferenceRoutingLatencyStore,
  ResolveManagedProviderCredential,
} from "@osva/domain";
import { inferenceRoutingRuntimePolicySchema } from "@osva-ai/contracts/schemas";
import type { InferenceRoutingPolicyVersionId } from "@osva-ai/contracts";
import {
  DeterministicEmbeddingProviderAdapter,
  EmbeddingGateway,
} from "@osva/embedding-gateway";
import { MemoryGateway } from "@osva/memory-gateway";
import {
  BudgetEnforcingModelGateway,
  CachingModelGateway,
  ModelGateway,
  RoutingModelGateway,
  type ModelProviderAdapter,
} from "@osva/model-gateway";
import type {
  ExactResponseCachePort,
  InferenceResponseCachePolicyV1,
} from "@osva-ai/contracts";
import { ModelProviderConnectionResolver } from "./model-provider-connection-resolver.js";
import {
  createInstrumentedRuntimeAdapter,
  createRunStepRecorder,
} from "@osva/observability";
import {
  EvaluationCoordinator,
  EvaluationRecoveryTick,
  ExecuteRunAttempt,
  ExecutionRecoveryTick,
  InferenceBudgetReconciliationCoordinator,
  InferenceBudgetReconciliationTick,
  JudgeTaskRecoveryCoordinator,
  PairwiseTaskRecoveryCoordinator,
} from "@osva/orchestration";
import { createBatchInferenceWorkerBundle } from "./create-batch-inference-worker.js";
import { createEvaluationJudgeInvokeOptionsResolver } from "./evaluation-judge-budget-invoke-options.js";
import { createEvaluationJudgeModelInvoker } from "./evaluation-judge-model-invoker.js";
import { RuntimeDispatcher } from "@osva/runtime-core";
import { DefaultToolPolicy, ToolGateway } from "@osva/tool-gateway";

import {
  assertDockerEngineAvailable,
  resolveContainerCapabilityBaseUrl,
  suggestContainerCapabilityBaseUrl,
} from "@osva/adapters-runtime-container";

import { loadWorkerConfig, type WorkerConfig } from "./config.js";
import { composeInferenceResponseCache } from "./inference-response-cache.js";
import { createDeclarativeToolMetadataResolver } from "./declarative-tool-metadata.js";
import { composeRuntimeExecutors } from "./runtime-composition.js";
import { createExecuteRunAttemptHandler } from "./execute-run-attempt-handler.js";
import { logError, logEvent } from "./log.js";
import {
  createWorkerApplication,
  type WorkerApplication,
  type WorkerStatus,
} from "./worker.js";

export interface WorkerProcess {
  readonly config: WorkerConfig;
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): WorkerStatus;
}

export interface WorkerProcessDependencies {
  readonly databaseFactory?: (connectionString: string) => Database;
  readonly queueFactory?: (valkeyUrl: string) => PingableJobQueue;
  readonly telemetry?: OpenTelemetryLifecycle;
  readonly runtime?: RuntimeAdapter;
  readonly clock?: { now(): Date };
  readonly openai?: Omit<OpenAIProviderAdapterOptions, "apiKey"> & {
    readonly apiKey?: string;
  };
  readonly anthropic?: Omit<AnthropicProviderAdapterOptions, "apiKey"> & {
    readonly apiKey?: string;
  };
  readonly gemini?: Omit<GeminiProviderAdapterOptions, "apiKey"> & {
    readonly apiKey?: string;
  };
  readonly artifactBlobStore?: ArtifactBlobStore;
  /** Hermetic-test injection for exact-response cache (not enabled in production). */
  readonly exactResponseCache?: ExactResponseCachePort;
  /**
   * Server-trusted cache policy for integration tests only. Ignored unless
   * {@link exactResponseCache} is also injected.
   */
  readonly trustedInferenceResponseCachePolicy?: InferenceResponseCachePolicyV1;
}

export function createWorkerProcess(
  env: NodeJS.ProcessEnv = process.env,
  databaseFactory: (connectionString: string) => Database = (
    connectionString,
  ) => createDatabase({ connectionString }),
  dependencies: WorkerProcessDependencies = {},
): WorkerProcess {
  env = applyHermeticExternalSecretGrants(env);
  const config = loadWorkerConfig(env);
  const artifactStorage = loadArtifactStorageConfig(env);
  const telemetryLifecycle =
    dependencies.telemetry ??
    createOpenTelemetryLifecycle(env, { defaultServiceName: "osva-worker" });
  const instrumentation = telemetryLifecycle.instrumentation;
  const createDatabaseHandle = dependencies.databaseFactory ?? databaseFactory;
  const createQueue =
    dependencies.queueFactory ??
    ((valkeyUrl: string) =>
      new BullMqJobQueue({
        url: valkeyUrl,
        instrumentation,
        logger: {
          info: logEvent,
          error: logError,
        },
      }));
  const database = createDatabaseHandle(config.databaseUrl);
  const queue = createQueue(config.valkeyUrl);
  const clock = dependencies.clock ?? { now: () => new Date() };
  const injectedRuntime = dependencies.runtime;
  let runtime: RuntimeAdapter | undefined = injectedRuntime;
  let capabilityServer: RuntimeCapabilityServer | undefined;
  let mcpClientPool:
    Awaited<ReturnType<typeof createMcpClientPool>> | undefined;
  let consumeStarted = false;
  let probeServer: ProcessProbeServer | undefined;
  let recoveryStopped = false;
  let recoveryLoop: Promise<void> | undefined;
  let judgeTaskCoordinator: JudgeTaskRecoveryCoordinator | undefined;
  let batchInferenceCoordinator:
    import("@osva/orchestration").BatchInferenceRecoveryCoordinator | undefined;
  let inferenceBudgetReconciliationCoordinator:
    InferenceBudgetReconciliationCoordinator | undefined;
  let pairwiseTaskCoordinator: PairwiseTaskRecoveryCoordinator | undefined;
  let interruptRecoverySleep: (() => void) | undefined;
  let inferenceResponseCacheClose: (() => Promise<void>) | undefined;
  let runLiveStreamPublisherClose: (() => Promise<void>) | undefined;

  const worker: WorkerApplication = createWorkerApplication({
    readinessCheck: async () => {
      await assertPostgresAndValkeyReady(
        database,
        queue,
        checkDatabaseConnection,
      );
      if (injectedRuntime === undefined) {
        await assertTrustedTypeScriptRuntimeReady({
          trustedRuntimeRoot: config.trustedRuntimeRoot ?? "",
        });
        if (config.containerEnabled) {
          await assertDockerEngineAvailable();
        }
      }
    },
    onStart: async () => {
      const composedInferenceCache =
        dependencies.exactResponseCache !== undefined
          ? {
              port: dependencies.exactResponseCache,
              close: async () => {
                const port = dependencies.exactResponseCache;
                if (
                  port !== undefined &&
                  "close" in port &&
                  typeof port.close === "function"
                ) {
                  await port.close();
                }
              },
            }
          : composeInferenceResponseCache({
              config,
              env,
              instrumentation,
            });
      inferenceResponseCacheClose = composedInferenceCache?.close;
      const exactResponseCache = composedInferenceCache?.port;

      const modelProfiles = new PostgresModelProfileRepository(database);
      const modelProviderConnections =
        new PostgresModelProviderConnectionRepository(database);
      const runsRepository = new PostgresRunRepository(database);
      const runCheckpointRepository = new PostgresRunCheckpointRepository(
        database,
      );
      const runOperationJournalRepository =
        new PostgresRunOperationJournalRepository(database);
      const agents = new PostgresAgentRepository(database);
      const connectors = new PostgresConnectorRepository(database);
      const memoryNamespaces = new PostgresMemoryNamespaceRepository(database);
      const evaluationSuites = new PostgresEvaluationSuiteRepository(database);
      const evaluationJudgeTasks = new PostgresEvaluationJudgeTaskRepository(
        database,
      );
      const evaluationComparisons = new PostgresEvaluationComparisonRepository(
        database,
      );
      const evaluationPairwiseTasks =
        new PostgresEvaluationComparisonPairwiseTaskRepository(database);
      const evaluationComparisonHumanReviews =
        new PostgresEvaluationComparisonHumanReviewRepository(database);
      mcpClientPool = createMcpClientPool({
        secretResolver: new ProcessEnvSecretResolver(env),
        stdioConnectorsEnabled: config.mcpStdioConnectorsEnabled,
        allowPrivateNetworks: config.mcpConnectorAllowPrivateNetworks,
      });
      const legacyModelProviders = composeModelProviders(env, dependencies);
      const managedCredentialRepository =
        new PostgresManagedCredentialRepository(database);
      const credentialMasterKey = loadCredentialMasterKey(env);
      const credentialEncryptor =
        credentialMasterKey === undefined
          ? undefined
          : new AesGcmCredentialEncryptor(credentialMasterKey);
      const externalSecretAllowlist = externalSecretAllowlistFromEnv(env);
      const externalSecretAuthorization = loadExternalSecretAuthorization(env);
      const resolveManagedProviderCredential =
        new ResolveManagedProviderCredential({
          credentials: managedCredentialRepository,
          encryptor: credentialEncryptor,
          securityAuditEvents: new PostgresSecurityAuditEventRepository(
            database,
          ),
          clock,
          ids: { createId: () => randomUUID() },
        });
      const modelProviderConnectionResolver =
        new ModelProviderConnectionResolver({
          connections: modelProviderConnections,
          modelProfiles,
          secretResolver: new ProcessEnvSecretResolver(env),
          legacyProviders: legacyModelProviders,
          policy: {
            envApiKeys: {
              OPENAI: dependencies.openai?.apiKey ?? env.OPENAI_API_KEY?.trim(),
              ANTHROPIC:
                dependencies.anthropic?.apiKey ?? env.ANTHROPIC_API_KEY?.trim(),
              GOOGLE_GEMINI:
                dependencies.gemini?.apiKey ??
                env.GOOGLE_GEMINI_API_KEY?.trim(),
            },
          },
          managedCredentials: resolveManagedProviderCredential,
          externalSecretAllowlist,
          externalSecretAuthorization,
        });
      const modelGatewayBase = new ModelGateway({
        modelProfiles,
        providers: legacyModelProviders,
        connectionResolver: modelProviderConnectionResolver,
      });
      const inferenceBudgetPolicies =
        new PostgresInferenceBudgetPolicyRepository(database);
      const inferenceBudgetAdmission =
        new PostgresInferenceBudgetAdmissionRepository(database);
      const inferenceBudgetOrdinalPort =
        new PostgresInferenceBudgetOrdinalRepository(database);
      const inferenceBudgetRecovery =
        new PostgresInferenceBudgetRecoveryRepository(database);
      const budgetEnforcingModelGateway = new BudgetEnforcingModelGateway({
        inner: modelGatewayBase,
        modelProfiles,
        admission: inferenceBudgetAdmission,
      });
      const inferenceRoutingPolicies =
        new PostgresInferenceRoutingPolicyRepository(database);
      const routingCircuitBreakerStore =
        new InferenceRoutingCircuitBreakerStore();
      const routingLatencyStore = new InferenceRoutingLatencyStore();
      const providerExecutionStack =
        exactResponseCache === undefined
          ? budgetEnforcingModelGateway
          : new CachingModelGateway({
              inner: budgetEnforcingModelGateway,
              modelProfiles,
              cache: exactResponseCache,
            });
      const toolsRepository = new PostgresToolRepository(database);
      const toolGateway = new ToolGateway({
        tools: toolsRepository,
        connectors,
        mcpClientPool,
        policy: new DefaultToolPolicy(),
      });
      const memoryGateway = new MemoryGateway({ memoryNamespaces });
      const knowledgeRepository = new PostgresKnowledgeRepository(database);
      const vectorStore = new PgVectorStore(database);
      const embeddingProviders: Record<
        string,
        DeterministicEmbeddingProviderAdapter | OpenAiCompatibleEmbeddingAdapter
      > = {
        DETERMINISTIC: new DeterministicEmbeddingProviderAdapter(),
      };
      const openAiKey = env.OSVA_KNOWLEDGE_EMBEDDING_API_KEY?.trim();
      if (openAiKey !== undefined && openAiKey.length > 0) {
        embeddingProviders.OPENAI_COMPATIBLE =
          new OpenAiCompatibleEmbeddingAdapter({
            provider: "OPENAI_COMPATIBLE",
            apiKey: openAiKey,
            baseURL: env.OSVA_KNOWLEDGE_EMBEDDING_BASE_URL?.trim(),
          });
      }
      const embeddingGateway = new EmbeddingGateway({
        providers: embeddingProviders,
      });
      const knowledgeRetriever = new KnowledgeRetriever({
        knowledge: knowledgeRepository,
        embeddings: embeddingGateway,
        vectorStore,
      });
      const domainKnowledgeGateway = new RuntimeKnowledgeGateway({
        retriever: knowledgeRetriever,
      });
      const workspaces = new PostgresWorkspaceRepository(database);
      const workspaceInferenceCachePolicies =
        new PostgresWorkspaceInferenceCachePolicyRepository(database);
      const artifactsRepository = new PostgresArtifactRepository(database);
      const artifactBlobStore =
        dependencies.artifactBlobStore ??
        (await resolveArtifactBlobStoreFromConfig(artifactStorage));
      const artifactApplication = createArtifactApplication({
        artifacts: artifactsRepository,
        blobStore: artifactBlobStore,
        workspaces,
        runs: runsRepository,
        maxBytes: artifactStorage.maxBytes,
        clock,
        ids: { createId: () => randomUUID() },
        logger: {
          info: logEvent,
          warn: logEvent,
        },
      });
      const runtimeArtifactApplication =
        createRuntimeArtifactApplication(artifactApplication);

      let runLiveStreamPublisher: ValkeyRunLiveStreamPublisher | undefined;
      if (config.runLiveStreamEnabled) {
        runLiveStreamPublisher = new ValkeyRunLiveStreamPublisher({
          url: config.valkeyUrl,
          onPublishError: (error) => {
            logError("worker.run_live_stream_publish_failed", error);
          },
        });
        await runLiveStreamPublisher.connect();
        runLiveStreamPublisherClose = async () => {
          await runLiveStreamPublisher?.close();
        };
      }

      const recorderDeps = {
        runs: runsRepository,
        modelProfiles,
        clock,
        ids: { createId: () => randomUUID() },
        instrumentation,
        logger: {
          info: logEvent,
          error: logError,
        },
        inferenceBudgetAdmission,
        resolveTrustedWorkspaceInferenceBudgetPolicy: (
          workspaceId: import("@osva-ai/contracts").WorkspaceId,
        ) =>
          inferenceBudgetPolicies.findRuntimePolicyByWorkspaceId(workspaceId),
        ...(runLiveStreamPublisher !== undefined
          ? {
              runLiveStream: runLiveStreamPublisher,
              runLiveStreamPolicy: {
                textDeltasVisible: config.runLiveStreamTextVisible,
              },
            }
          : {}),
      };
      const scopedModel = (
        execution: Parameters<typeof createRunStepRecorder>[0],
      ) => {
        const routingPolicyRaw = execution.policyContext?.inferenceRouting;
        const routingPolicyParsed =
          inferenceRoutingRuntimePolicySchema.safeParse(routingPolicyRaw);
        const routingCircuitBreaker =
          routingPolicyParsed.success &&
          routingPolicyParsed.data.enabled === true &&
          routingPolicyParsed.data.policyVersionId !== undefined
            ? routingCircuitBreakerStore.resolve({
                workspaceId: execution.workspaceId,
                policyVersionId: routingPolicyParsed.data
                  .policyVersionId as InferenceRoutingPolicyVersionId,
                circuitBreaker:
                  routingPolicyParsed.data.definition?.circuitBreaker,
              })
            : undefined;
        const routedProviderStack = new RoutingModelGateway({
          inner: providerExecutionStack,
          modelProfiles,
          connections: modelProviderConnections,
          circuitBreaker: routingCircuitBreaker,
          latencyStore: routingLatencyStore,
          persistDecision: async (decision) => {
            const decisionId =
              randomUUID() as import("@osva-ai/contracts").InferenceRoutingDecisionId;
            try {
              await inferenceRoutingPolicies.saveRoutingDecision({
                id: decisionId,
                workspaceId: execution.workspaceId,
                policyVersionId: decision.policyVersionId,
                decision: {
                  ...decision,
                  id: decisionId,
                  runId: execution.runId,
                },
                createdAt: clock.now(),
              });
            } catch (error) {
              logError(
                "worker.inference_routing_decision_persist_failed",
                error,
              );
            }
          },
        });
        return createRunStepRecorder(execution, {
          ...recorderDeps,
          inferenceBudgetOrdinalPort,
        }).wrapModelGateway(routedProviderStack);
      };
      const scopedTool = (
        execution: Parameters<typeof createRunStepRecorder>[0],
      ) =>
        createRunStepRecorder(execution, recorderDeps).wrapToolGateway(
          toolGateway,
        );
      const scopedMemory = (
        execution: Parameters<typeof createRunStepRecorder>[0],
      ) =>
        createRunStepRecorder(execution, recorderDeps).wrapMemoryGateway(
          memoryGateway,
        );
      const scopedKnowledge = (
        execution: Parameters<typeof createRunStepRecorder>[0],
      ) =>
        createRunStepRecorder(execution, recorderDeps).wrapKnowledgeGateway(
          domainKnowledgeGateway,
        );

      let capabilityBaseUrl = config.runtimeCapabilityBaseUrl;
      const executionBootstrapStore = new RuntimeExecutionBootstrapStore();
      if (config.runtimeCapabilitySecret !== undefined) {
        const bridge = new RuntimeCapabilityBridge({
          secret: config.runtimeCapabilitySecret,
          runs: runsRepository,
          agents,
          executionBootstrap: executionBootstrapStore,
          clock,
          logger: {
            info: logEvent,
            error: logError,
          },
          createScopedModelGateway: scopedModel,
          createScopedToolGateway: scopedTool,
          createScopedMemoryGateway: scopedMemory,
          createScopedKnowledgeGateway: scopedKnowledge,
          artifactApplication: runtimeArtifactApplication,
          maxArtifactBytes: artifactStorage.maxBytes,
        });
        const capabilityHost = resolveRuntimeCapabilityListenHost({
          containerEnabled: config.containerEnabled,
          configuredHost: config.runtimeCapabilityHost,
        });
        capabilityServer = await startRuntimeCapabilityServer({
          host: capabilityHost,
          port: config.runtimeCapabilityPort,
          handler: bridge.handle,
          rawHandler: createArtifactCapabilityRawHandler(bridge, {
            artifacts: runtimeArtifactApplication,
            maxBytes: artifactStorage.maxBytes,
            logger: {
              info: logEvent,
              error: logError,
            },
          }),
        });
        capabilityBaseUrl = capabilityBaseUrl ?? capabilityServer.origin;
        logEvent("worker.runtime_capability_listening", {
          host: capabilityHost,
          port: capabilityServer.port,
        });
      }

      const containerCapabilityBaseUrl = resolveContainerCapabilityBaseUrl({
        containerCapabilityBaseUrl: config.containerCapabilityBaseUrl,
        runtimeCapabilityBaseUrl: capabilityBaseUrl,
        suggestedBaseUrl:
          capabilityServer === undefined
            ? undefined
            : suggestContainerCapabilityBaseUrl(capabilityServer.port),
      });

      const baseRuntime =
        injectedRuntime ??
        new RuntimeDispatcher({
          executors: composeRuntimeExecutors({
            config,
            trusted: {
              trustedRuntimeRoot: config.trustedRuntimeRoot ?? "",
              trustedAdapter: new TrustedTypeScriptRuntimeAdapter({
                trustedRuntimeRoot: config.trustedRuntimeRoot ?? "",
                logger: {
                  info: logEvent,
                  error: logError,
                },
                toolGateway,
                memoryGateway,
                createScopedModelGateway: scopedModel,
                createScopedToolGateway: scopedTool,
                createScopedMemoryGateway: scopedMemory,
                createScopedKnowledgeGateway: scopedKnowledge,
                artifactRuntimeApplication: createTrustedRuntimeArtifactBridge(
                  runtimeArtifactApplication,
                ),
              }),
            },
            remoteHttp: {
              getCapabilityBaseUrl: () => capabilityBaseUrl,
              capabilitySecret: config.runtimeCapabilitySecret ?? "",
              allowPrivateNetworks: config.remoteHttpAllowPrivateNetworks,
              clock,
              logger: {
                info: logEvent,
                error: logError,
              },
            },
            declarative: {
              createScopedModelGateway: scopedModel,
              createScopedToolGateway: scopedTool,
              createScopedKnowledgeGateway: (execution) => {
                const gateway = scopedKnowledge(execution);
                if (gateway === undefined) {
                  return undefined;
                }
                return {
                  search: (
                    _exec: ExecutionRequest,
                    bindingName: string,
                    request: KnowledgeSearchRequestV1,
                  ) => gateway.search(bindingName, request),
                };
              },
              createScopedMemoryGateway: (execution) => {
                const gateway = scopedMemory(execution);
                if (gateway === undefined) {
                  return undefined;
                }
                return {
                  list: (
                    request: MemoryListRequest,
                    authorization: MemoryAuthorization,
                  ) => gateway.list(request, authorization),
                };
              },
              resolveToolMetadata:
                createDeclarativeToolMetadataResolver(toolsRepository),
              logger: {
                info: logEvent,
                error: logError,
              },
            },
            container: config.containerEnabled
              ? {
                  getCapabilityBaseUrl: () => containerCapabilityBaseUrl,
                  capabilitySecret: config.runtimeCapabilitySecret ?? "",
                  executionBootstrap: executionBootstrapStore,
                  clock,
                  logger: {
                    info: logEvent,
                    error: logError,
                  },
                }
              : undefined,
            secretResolver: new ProcessEnvSecretResolver(env),
          }),
        });
      runtime = createInstrumentedRuntimeAdapter(baseRuntime, instrumentation);
      const executeRunAttempt = new ExecuteRunAttempt({
        runs: runsRepository,
        agents,
        checkpoints: runCheckpointRepository,
        operationJournal: runOperationJournalRepository,
        runtime,
        instrumentation,
        executionOwner: `worker:${hostname()}:${String(process.pid)}:${randomUUID()}`,
        leaseTtlMs: config.leaseTtlMs,
        heartbeatIntervalMs: config.heartbeatIntervalMs,
        resolveExecutionPolicyContext: async (workspaceId) => {
          const routingPolicy =
            await inferenceRoutingPolicies.findRuntimePolicyByWorkspaceId(
              workspaceId,
            );
          const budgetPolicy =
            await inferenceBudgetPolicies.findRuntimePolicyByWorkspaceId(
              workspaceId,
            );
          const context: Record<string, unknown> = {
            inferenceRouting: mergeTrustedInferenceRoutingPolicy(routingPolicy),
            inferenceBudget:
              mergeTrustedInferenceBudgetRuntimePolicy(budgetPolicy),
          };
          if (exactResponseCache !== undefined) {
            if (
              dependencies.trustedInferenceResponseCachePolicy !== undefined
            ) {
              context.inferenceResponseCache =
                dependencies.trustedInferenceResponseCachePolicy;
            } else {
              const cachePolicy =
                await workspaceInferenceCachePolicies.findRuntimePolicyByWorkspaceId(
                  workspaceId,
                );
              context.inferenceResponseCache =
                mergeTrustedInferenceResponseCachePolicy(cachePolicy);
            }
          }
          return Object.freeze(context);
        },
      });
      const evaluationRunApplication = createEvaluationRunApplication({
        evaluationSuites,
        runs: runsRepository,
        agents,
        queue,
        clock,
        ids: { createId: () => randomUUID() },
        judgeTasks: evaluationJudgeTasks,
        modelProfiles,
      });
      const judgeInvokeOptions = createEvaluationJudgeInvokeOptionsResolver({
        policies: inferenceBudgetPolicies,
        admission: inferenceBudgetAdmission,
        modelProfiles,
      });
      const judgeTaskProcessor = new ProcessEvaluationJudgeTasks({
        evaluationSuites,
        runs: runsRepository,
        agents,
        queue,
        ids: { createId: () => randomUUID() },
        clock,
        judgeTasks: evaluationJudgeTasks,
        judgeModel: createEvaluationJudgeModelInvoker(
          budgetEnforcingModelGateway,
        ),
        modelProfiles,
        executionOwner: `worker:${hostname()}:${String(process.pid)}:judge`,
        judgeInvokeOptions,
      });
      judgeTaskCoordinator = new JudgeTaskRecoveryCoordinator({
        processor: judgeTaskProcessor,
        batchLimit:
          config.recoveryBatchLimit > 0 ? config.recoveryBatchLimit : 20,
      });
      const pairwiseTaskProcessor =
        new ProcessEvaluationComparisonPairwiseTasks({
          comparisons: evaluationComparisons,
          pairwiseTasks: evaluationPairwiseTasks,
          humanReviews: evaluationComparisonHumanReviews,
          evaluationSuites,
          runs: runsRepository,
          clock,
          ids: { createId: () => randomUUID() },
          judgeModel: createEvaluationJudgeModelInvoker(
            budgetEnforcingModelGateway,
          ),
          modelProfiles,
          executionOwner: `worker:${hostname()}:${String(process.pid)}:pairwise`,
          judgeInvokeOptions,
        });
      pairwiseTaskCoordinator = new PairwiseTaskRecoveryCoordinator({
        processor: pairwiseTaskProcessor,
        batchLimit:
          config.recoveryBatchLimit > 0 ? config.recoveryBatchLimit : 20,
      });
      const evaluationRecoveryTick = new EvaluationRecoveryTick({
        evaluationSuites,
        runs: runsRepository,
        agents,
        queue,
        clock,
        ids: { createId: () => randomUUID() },
        judgeTasks: evaluationJudgeTasks,
        modelProfiles,
        reconcileEvaluationCase:
          evaluationRunApplication.reconcileEvaluationCase,
        judgeTaskCoordinator,
        pairwiseTaskCoordinator,
        instrumentation,
        logger: {
          info: logEvent,
          error: (event, fields) => logEvent(event, fields ?? {}),
        },
      });
      const batchInferenceBundle = createBatchInferenceWorkerBundle({
        database,
        secretResolver: new ProcessEnvSecretResolver(env),
        managedCredentials: resolveManagedProviderCredential,
        externalSecretAllowlist,
        externalSecretAuthorization,
        clock,
        batchLimit:
          config.recoveryBatchLimit > 0 ? config.recoveryBatchLimit : 20,
        instrumentation,
        inferenceBudgetPolicies,
        inferenceBudgetAdmission,
      });
      batchInferenceCoordinator = batchInferenceBundle.coordinator;
      const inferenceBudgetReconciliationTick =
        new InferenceBudgetReconciliationTick({
          recovery: inferenceBudgetRecovery,
          admission: inferenceBudgetAdmission,
          policies: inferenceBudgetPolicies,
          clock,
          batchLimit:
            config.recoveryBatchLimit > 0 ? config.recoveryBatchLimit : 20,
          logger: {
            info: logEvent,
            error: (event, fields) => logEvent(event, fields ?? {}),
          },
        });
      inferenceBudgetReconciliationCoordinator =
        new InferenceBudgetReconciliationCoordinator({
          tick: inferenceBudgetReconciliationTick,
          batchLimit:
            config.recoveryBatchLimit > 0 ? config.recoveryBatchLimit : 20,
        });
      const recoveryTick = new ExecutionRecoveryTick({
        runs: runsRepository,
        queue,
        checkpoints: runCheckpointRepository,
        operationJournal: runOperationJournalRepository,
        agents,
        createRunAttemptId: () =>
          randomUUID() as import("@osva-ai/contracts").RunAttemptId,
        clock,
        expiredBatchLimit: config.recoveryBatchLimit,
        transportBatchLimit: config.transportRepairBatchLimit,
        instrumentation,
        evaluationRecovery: evaluationRecoveryTick,
        batchInferenceCoordinator,
        inferenceBudgetReconciliationCoordinator,
        logger: {
          info: logEvent,
          error: (event, fields) => logEvent(event, fields ?? {}),
        },
      });
      const evaluationCoordinator = new EvaluationCoordinator({
        reconcileEvaluationCase:
          evaluationRunApplication.reconcileEvaluationCase,
        instrumentation,
      });
      await queue.consume(
        createExecuteRunAttemptHandler(
          executeRunAttempt,
          clock,
          evaluationCoordinator,
        ),
      );
      consumeStarted = true;
      probeServer = await startProcessProbeServer({
        host: config.health.host,
        port: config.health.port,
        readinessCheck: async () => {
          await assertPostgresAndValkeyReady(
            database,
            queue,
            checkDatabaseConnection,
          );
        },
      });
      recoveryStopped = false;
      recoveryLoop = (async () => {
        while (!recoveryStopped) {
          try {
            await recoveryTick.execute();
          } catch (error) {
            logError("execution.recovery.tick_failed", error);
          }
          if (recoveryStopped) {
            break;
          }
          await new Promise<void>((resolve) => {
            if (recoveryStopped) {
              resolve();
              return;
            }
            const timer = setTimeout(() => {
              interruptRecoverySleep = undefined;
              resolve();
            }, config.recoveryPollMs);
            interruptRecoverySleep = () => {
              clearTimeout(timer);
              interruptRecoverySleep = undefined;
              resolve();
            };
          });
        }
      })();
    },
    onClose: async () => {
      recoveryStopped = true;
      interruptRecoverySleep?.();
      if (recoveryLoop !== undefined) {
        await recoveryLoop.catch(() => undefined);
      }
      if (judgeTaskCoordinator !== undefined) {
        await judgeTaskCoordinator.drain();
      }
      if (pairwiseTaskCoordinator !== undefined) {
        await pairwiseTaskCoordinator.drain();
      }
      if (batchInferenceCoordinator !== undefined) {
        await batchInferenceCoordinator.drain();
      }
      if (inferenceBudgetReconciliationCoordinator !== undefined) {
        await inferenceBudgetReconciliationCoordinator.drain();
      }
      if (probeServer !== undefined) {
        await probeServer.close();
        probeServer = undefined;
      }
      if (runtime !== undefined && isClosableRuntime(runtime)) {
        await runtime.close();
      }
      if (capabilityServer !== undefined) {
        await capabilityServer.close();
      }
      if (mcpClientPool !== undefined) {
        await mcpClientPool.close();
      }
      if (inferenceResponseCacheClose !== undefined) {
        await inferenceResponseCacheClose();
      }
      if (runLiveStreamPublisherClose !== undefined) {
        await runLiveStreamPublisherClose();
      }
      await queue.shutdown();
      await database.close();
      await telemetryLifecycle.shutdown();
    },
  });

  return {
    config,
    status: () => worker.status(),
    async start() {
      await worker.start();
      logEvent("worker.started", { consuming: consumeStarted });
    },
    async stop() {
      if (worker.status() === "stopped") {
        await worker.stop();
        return;
      }

      logEvent("worker.shutting_down");
      await worker.stop();
      logEvent("worker.shutdown_complete");
    },
  };
}

function composeModelProviders(
  env: NodeJS.ProcessEnv,
  dependencies: WorkerProcessDependencies,
): Partial<Record<ModelProvider, ModelProviderAdapter>> {
  const providers: Partial<Record<ModelProvider, ModelProviderAdapter>> = {};

  const openaiApiKey =
    dependencies.openai?.apiKey ?? env.OPENAI_API_KEY?.trim();
  if (openaiApiKey !== undefined && openaiApiKey.length > 0) {
    providers.OPENAI = new OpenAIProviderAdapter({
      apiKey: openaiApiKey,
      baseURL: dependencies.openai?.baseURL,
      fetch: dependencies.openai?.fetch,
      maxRetries: dependencies.openai?.maxRetries,
      timeout: dependencies.openai?.timeout,
    });
  }

  const anthropicApiKey =
    dependencies.anthropic?.apiKey ?? env.ANTHROPIC_API_KEY?.trim();
  if (anthropicApiKey !== undefined && anthropicApiKey.length > 0) {
    providers.ANTHROPIC = new AnthropicProviderAdapter({
      apiKey: anthropicApiKey,
      baseURL: dependencies.anthropic?.baseURL,
      fetch: dependencies.anthropic?.fetch,
      maxRetries: dependencies.anthropic?.maxRetries,
      timeout: dependencies.anthropic?.timeout,
    });
  }

  const geminiApiKey =
    dependencies.gemini?.apiKey ?? env.GOOGLE_GEMINI_API_KEY?.trim();
  if (geminiApiKey !== undefined && geminiApiKey.length > 0) {
    providers.GOOGLE_GEMINI = new GeminiProviderAdapter({
      apiKey: geminiApiKey,
      baseURL: dependencies.gemini?.baseURL,
      fetch: dependencies.gemini?.fetch,
      timeout: dependencies.gemini?.timeout,
    });
  }

  return providers;
}

function createTrustedRuntimeArtifactBridge(
  artifacts: ReturnType<typeof createRuntimeArtifactApplication>,
) {
  return {
    getRuntimeArtifact: {
      execute: (
        artifactId: string,
        execution: {
          readonly workspaceId: import("@osva-ai/contracts").WorkspaceId;
          readonly runId: import("@osva-ai/contracts").RunId;
          readonly runAttemptId: import("@osva-ai/contracts").RunAttemptId;
        },
      ) =>
        artifacts.getRuntimeArtifact.execute(
          artifactId as ArtifactId,
          execution,
        ),
    },
    createRuntimeArtifact: {
      execute: (command: {
        readonly execution: {
          readonly workspaceId: import("@osva-ai/contracts").WorkspaceId;
          readonly runId: import("@osva-ai/contracts").RunId;
          readonly runAttemptId: import("@osva-ai/contracts").RunAttemptId;
        };
        readonly name: string;
        readonly mediaType: string;
        readonly metadata?: JsonObject;
        readonly content: import("node:stream").PassThrough;
        readonly idempotencyKey?: string;
        readonly expectedDigest?: string;
      }) => artifacts.createRuntimeArtifact.execute(command),
    },
    openRuntimeArtifactContent: {
      execute: async (
        artifactId: string,
        execution: {
          readonly workspaceId: import("@osva-ai/contracts").WorkspaceId;
          readonly runId: import("@osva-ai/contracts").RunId;
          readonly runAttemptId: import("@osva-ai/contracts").RunAttemptId;
        },
      ) => {
        const view = await artifacts.getRuntimeArtifact.execute(
          artifactId as ArtifactId,
          execution,
        );
        const opened = await artifacts.openRuntimeArtifactContent.execute(
          artifactId as ArtifactId,
          execution,
        );
        return {
          artifact: view,
          content: opened.content,
        };
      },
    },
  };
}

function isClosableRuntime(
  value: RuntimeAdapter,
): value is RuntimeAdapter & { close(): Promise<void> } {
  return (
    "close" in value &&
    typeof (value as { close?: unknown }).close === "function"
  );
}
