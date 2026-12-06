import { AnthropicProviderAdapter } from "@osva/adapters-model-anthropic";
import { GeminiProviderAdapter } from "@osva/adapters-model-gemini";
import {
  OPENAI_CONNECTION_RESOLVED_MAX_RETRIES,
  OpenAIProviderAdapter,
} from "@osva/adapters-model-openai";
import type {
  ModelProfileId,
  ModelProvider,
  ModelProviderConnectionId,
  ModelProviderConnectionVersionId,
  SecretResolver,
  WorkspaceId,
} from "@osva-ai/contracts";
import type { ExternalSecretAuthorization } from "@osva-ai/contracts/external-secret-policy";
import {
  MODEL_ERROR_CODES,
  PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES,
  isManagedSecretReference,
} from "@osva-ai/contracts";
import {
  ModelProviderConnectionNotFoundError,
  ModelProviderConnectionVersionNotFoundError,
  type ModelProviderConnection,
  type ModelProviderConnectionRepository,
  type ModelProviderConnectionVersion,
  type ModelProfileRepository,
  type ResolveManagedProviderCredential,
} from "@osva/domain";
import {
  ModelGatewayError,
  type ModelProviderAdapter,
} from "@osva/model-gateway";

import {
  ProviderModelCatalogCache,
  ProviderModelDiscoveryError,
  discoverProviderModels,
  providerModelCatalogCacheKey,
  type ProviderModelCatalog,
} from "./discover-provider-models.js";
import {
  connectivityProbeFailureToVerificationDiagnostics,
  type ModelProviderConnectionTestExecutionResult,
} from "@osva/domain";
import {
  connectivityProbeDiagnosticsSummary,
  runModelProviderConnectivityProbe,
} from "./model-provider-connectivity-probe.js";
import {
  pinnedProviderCredentialFetch,
  resolveProviderConnectionCredential,
} from "./resolve-connection-credential.js";

export type { ModelProviderConnectionTestExecutionResult } from "@osva/domain";

export const CONNECTION_TEST_TIMEOUT_MS = 15_000;
const CONNECTION_GENERATE_TIMEOUT_MS = 120_000;

export interface ModelProviderConnectionResolutionPolicy {
  readonly envApiKeys: Partial<Record<ModelProvider, string | undefined>>;
}

export interface ModelProviderConnectionResolverDependencies {
  readonly connections: ModelProviderConnectionRepository;
  readonly modelProfiles: ModelProfileRepository;
  readonly secretResolver: SecretResolver;
  readonly legacyProviders: Partial<
    Record<ModelProvider, ModelProviderAdapter>
  >;
  readonly policy: ModelProviderConnectionResolutionPolicy;
  readonly managedCredentials?: ResolveManagedProviderCredential;
  readonly externalSecretAllowlist?: ReadonlySet<string>;
  readonly externalSecretAuthorization?: ExternalSecretAuthorization;
}

export class ModelProviderConnectionResolver {
  private readonly catalogCache = new ProviderModelCatalogCache();

  constructor(
    private readonly deps: ModelProviderConnectionResolverDependencies,
  ) {}

  async resolveForModelProfileVersion(input: {
    readonly modelProfileId: ModelProfileId;
    readonly modelProviderConnectionVersionId:
      ModelProviderConnectionVersionId | undefined;
    readonly provider: ModelProvider;
  }): Promise<ModelProviderAdapter> {
    if (input.modelProviderConnectionVersionId === undefined) {
      return this.legacyAdapter(input.provider);
    }

    const profile = await this.deps.modelProfiles.findModelProfileById(
      input.modelProfileId,
    );
    if (profile === null) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROFILE_VERSION_NOT_FOUND,
        "ModelProfileVersion was not found.",
      );
    }

    const connectionVersion =
      await this.deps.connections.findConnectionVersionById(
        input.modelProviderConnectionVersionId,
      );
    if (connectionVersion === null) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        "The configured model provider connection is unavailable.",
      );
    }

    const connection =
      await this.deps.connections.findConnectionByWorkspaceAndId(
        profile.workspaceId,
        connectionVersion.connectionId,
      );
    if (connection === null) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        "The configured model provider connection is unavailable.",
      );
    }

    if (connection.provider !== input.provider) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        "The configured model provider connection is unavailable.",
      );
    }

    return this.buildAdapter(
      connection,
      connectionVersion,
      PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_EXECUTION,
    );
  }

  async testConnection(input: {
    readonly connection: ModelProviderConnection;
    readonly version: ModelProviderConnectionVersion;
    readonly model: string;
  }): Promise<ModelProviderConnectionTestExecutionResult> {
    const checkedAt = new Date().toISOString();
    const model = input.model.trim();
    if (model.length === 0) {
      return {
        status: "FAILED",
        checkedAt,
        code: MODEL_ERROR_CODES.MODEL_INVALID_REQUEST,
      };
    }

    try {
      const adapter = await this.buildAdapter(
        input.connection,
        input.version,
        PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_CONNECTIVITY_TEST,
      );
      const probe = await runModelProviderConnectivityProbe({
        adapter,
        provider: input.connection.provider,
        model,
        signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS),
      });
      if (probe.ok) {
        return { status: "READY", checkedAt };
      }
      return {
        status: "FAILED",
        checkedAt,
        code: probe.code,
        verificationDiagnostics:
          connectivityProbeFailureToVerificationDiagnostics(probe.diagnostics, {
            providerCode: probe.code,
            summary: connectivityProbeDiagnosticsSummary(
              probe.diagnostics,
              probe.code,
            ),
          }),
      };
    } catch (error) {
      const code =
        error instanceof ModelGatewayError
          ? error.code
          : MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE;
      return { status: "FAILED", checkedAt, code };
    }
  }

  /**
   * Lists models for one connection version.
   * Authorization is checked by the caller. Credential lifecycle is rechecked
   * before a cached catalog is returned. The catalog does not prove inference.
   * Permission: workspace READ on the connection version.
   */
  async discoverModels(input: {
    readonly workspaceId: WorkspaceId;
    readonly connectionId: ModelProviderConnectionId;
    readonly connectionVersionId: ModelProviderConnectionVersionId;
    readonly refresh: boolean;
    readonly signal?: AbortSignal;
  }): Promise<ProviderModelCatalog> {
    const connection =
      await this.deps.connections.findConnectionByWorkspaceAndId(
        input.workspaceId,
        input.connectionId,
      );
    if (connection === null) {
      throw new ModelProviderConnectionNotFoundError(input.connectionId);
    }
    const version =
      await this.deps.connections.findConnectionVersionByConnectionAndId(
        connection.id,
        input.connectionVersionId,
      );
    if (version === null) {
      throw new ModelProviderConnectionVersionNotFoundError(
        input.connectionVersionId,
      );
    }

    const cacheKey = providerModelCatalogCacheKey({
      workspaceId: connection.workspaceId,
      connectionVersionId: version.id,
      credentialIdentity: catalogCredentialIdentity(version),
      endpointIdentity: version.endpoint?.baseUrl ?? "official",
    });
    const now = Date.now();
    let apiKey: string;
    try {
      apiKey = await resolveProviderConnectionCredential({
        workspaceId: connection.workspaceId,
        provider: connection.provider,
        endpoint: version.endpoint,
        credentialRef: version.credentialRef,
        purpose:
          PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_DISCOVERY,
        secretResolver: this.deps.secretResolver,
        envApiKeys: this.deps.policy.envApiKeys,
        allowlist: this.deps.externalSecretAllowlist,
        externalSecretAuthorization: this.deps.externalSecretAuthorization,
        managedCredentials: this.deps.managedCredentials,
      });
    } catch (error) {
      this.catalogCache.delete(cacheKey);
      throw mapDiscoveryResolutionError(error);
    }

    const cached = this.catalogCache.get(cacheKey, now);
    if (
      cached !== undefined &&
      (!input.refresh || this.catalogCache.withinRefreshCooldown(cacheKey, now))
    ) {
      return cached;
    }

    const fetchImpl = await pinnedProviderCredentialFetch({
      provider: connection.provider,
      endpoint: version.endpoint,
    });
    const catalog = await discoverProviderModels({
      provider: connection.provider,
      apiKey,
      endpoint: version.endpoint,
      fetchImpl,
      signal: input.signal,
    });
    this.catalogCache.set(cacheKey, catalog, now);
    return catalog;
  }

  private legacyAdapter(provider: ModelProvider): ModelProviderAdapter {
    const adapter = this.deps.legacyProviders[provider];
    if (adapter === undefined) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        "The configured model provider is unavailable.",
      );
    }

    return adapter;
  }

  private async buildAdapter(
    connection: ModelProviderConnection,
    version: ModelProviderConnectionVersion,
    purpose: (typeof PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES)[keyof typeof PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES],
  ): Promise<ModelProviderAdapter> {
    const endpoint = version.endpoint;
    const apiKey = await resolveProviderConnectionCredential({
      workspaceId: connection.workspaceId,
      provider: connection.provider,
      endpoint,
      credentialRef: version.credentialRef,
      purpose,
      secretResolver: this.deps.secretResolver,
      envApiKeys: this.deps.policy.envApiKeys,
      allowlist: this.deps.externalSecretAllowlist,
      externalSecretAuthorization: this.deps.externalSecretAuthorization,
      managedCredentials: this.deps.managedCredentials,
    });
    const fetchImpl = await pinnedProviderCredentialFetch({
      provider: connection.provider,
      endpoint,
    });

    switch (connection.provider) {
      case "OPENAI":
        // Connection-bound OpenAI adapters disable SDK retries platform-wide so
        // one ModelGateway.generateText maps to one billable HTTP attempt (see Anthropic).
        return new OpenAIProviderAdapter({
          apiKey,
          baseURL: endpoint?.baseUrl,
          fetch: fetchImpl,
          maxRetries: OPENAI_CONNECTION_RESOLVED_MAX_RETRIES,
          timeout: CONNECTION_GENERATE_TIMEOUT_MS,
        });
      case "ANTHROPIC":
        return new AnthropicProviderAdapter({
          apiKey,
          baseURL: endpoint?.baseUrl,
          fetch: fetchImpl,
          timeout: CONNECTION_GENERATE_TIMEOUT_MS,
          anthropicWorkspaceId: endpoint?.anthropicWorkspaceId,
        });
      case "GOOGLE_GEMINI":
        return new GeminiProviderAdapter({
          apiKey,
          baseURL: endpoint?.baseUrl,
          fetch: fetchImpl,
          timeout: CONNECTION_GENERATE_TIMEOUT_MS,
        });
      default:
        throw new ModelGatewayError(
          MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
          "The configured model provider is unavailable.",
        );
    }
  }
}

function catalogCredentialIdentity(
  version: ModelProviderConnectionVersion,
): string {
  const reference = version.credentialRef;
  if (
    reference !== undefined &&
    isManagedSecretReference(reference) &&
    reference.credentialVersionId.length > 0
  ) {
    return `managed:${reference.credentialVersionId}`;
  }
  if (reference?.key !== undefined && reference.key.length > 0) {
    return `environment:${reference.key}`;
  }
  return "unconfigured";
}

function mapDiscoveryResolutionError(error: unknown): Error {
  if (error instanceof ProviderModelDiscoveryError) {
    return error;
  }
  if (error instanceof ModelGatewayError) {
    if (error.code === MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR) {
      return new ProviderModelDiscoveryError(
        "authentication_rejected",
        "Your API key was rejected by the provider. Check the key and try again.",
      );
    }
    if (
      error.code === MODEL_ERROR_CODES.MODEL_RATE_LIMITED ||
      error.code === MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED
    ) {
      return new ProviderModelDiscoveryError(
        "quota",
        "Your provider account has insufficient quota or billing access.",
      );
    }
    return new ProviderModelDiscoveryError(
      "unavailable",
      "OSVA could not retrieve the model catalog.",
    );
  }
  return new ProviderModelDiscoveryError(
    "unavailable",
    "OSVA could not retrieve the model catalog.",
  );
}
