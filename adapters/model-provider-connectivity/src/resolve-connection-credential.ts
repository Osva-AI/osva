import {
  PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES,
  credentialEndpointRequiresExplicitAuthorization,
  isManagedSecretReference,
  officialModelProviderBaseUrl,
  type ModelProvider,
  type ModelProviderConnectionEndpoint,
  type ProviderCredentialResolutionPurpose,
  type SecretReference,
  type SecretResolver,
  type ManagedCredentialId,
  type ManagedCredentialVersionId,
  type WorkspaceId,
  MODEL_ERROR_CODES,
} from "@osva-ai/contracts";
import {
  EXTERNAL_SECRET_PURPOSES,
  defaultExternalSecretAllowlist,
  isExternalSecretAuthorized,
  modelProviderEnvironmentName,
  type ExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";
import {
  ProviderCredentialEndpointRejectedError,
  type ResolveManagedProviderCredential,
} from "@osva/domain";
import { ModelGatewayError } from "@osva/model-gateway";
import {
  createPinnedOutboundFetch,
  evaluateRemoteHttpDestination,
} from "@osva/outbound-network";

export interface ResolveProviderConnectionCredentialInput {
  readonly workspaceId: WorkspaceId;
  readonly provider: ModelProvider;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly credentialRef: SecretReference | undefined;
  readonly purpose: ProviderCredentialResolutionPurpose;
  readonly secretResolver: SecretResolver;
  readonly envApiKeys: Partial<Record<ModelProvider, string | undefined>>;
  readonly allowlist?: ReadonlySet<string>;
  readonly externalSecretAuthorization?: ExternalSecretAuthorization;
  readonly managedCredentials?: ResolveManagedProviderCredential;
}

const CREDENTIALS_UNAVAILABLE =
  "Model provider credentials are not configured.";
const ENDPOINT_REJECTED =
  "The configured model provider endpoint is not allowed.";

/**
 * Resolves a provider credential only after the destination is authorized.
 * Custom endpoints never receive the process-wide provider API key fallback.
 */
export async function resolveProviderConnectionCredential(
  input: ResolveProviderConnectionCredentialInput,
): Promise<string> {
  const custom = credentialEndpointRequiresExplicitAuthorization(
    input.provider,
    input.endpoint,
  );
  if (custom && input.endpoint?.authorizeCredentialUse !== true) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
      ENDPOINT_REJECTED,
    );
  }

  await assertDestinationAllowed(input.provider, input.endpoint);

  if (input.credentialRef === undefined) {
    if (custom) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        ENDPOINT_REJECTED,
      );
    }
    return fallbackApiKey(input);
  }

  if (isManagedSecretReference(input.credentialRef)) {
    return resolveManaged(input);
  }

  if (!environmentCredentialAuthorized(input, input.credentialRef.key)) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }

  try {
    const resolved = await input.secretResolver.resolve(input.credentialRef, {
      workspaceId: input.workspaceId,
      purpose: EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER,
      provider: input.provider,
    });
    if (resolved.trim().length === 0) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
        CREDENTIALS_UNAVAILABLE,
      );
    }
    return resolved;
  } catch (error) {
    if (error instanceof ModelGatewayError) {
      throw error;
    }
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }
}

/**
 * Fetch implementation that revalidates the destination and does not follow redirects.
 * Official provider hosts never opt into private-network access.
 */
export async function pinnedProviderCredentialFetch(input: {
  readonly provider: ModelProvider;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
}): Promise<typeof fetch> {
  const official = !credentialEndpointRequiresExplicitAuthorization(
    input.provider,
    input.endpoint,
  );
  const allowPrivateNetworks = official
    ? false
    : input.endpoint?.allowPrivateNetworks === true;
  await assertDestinationAllowed(input.provider, input.endpoint);
  return createPinnedOutboundFetch({ allowPrivateNetworks });
}

export { PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES };

async function assertDestinationAllowed(
  provider: ModelProvider,
  endpoint: ModelProviderConnectionEndpoint | undefined,
): Promise<void> {
  const official = !credentialEndpointRequiresExplicitAuthorization(
    provider,
    endpoint,
  );
  const baseUrl = endpoint?.baseUrl ?? officialModelProviderBaseUrl(provider);
  const allowPrivateNetworks = official
    ? false
    : endpoint?.allowPrivateNetworks === true;
  const decision = await evaluateRemoteHttpDestination(baseUrl, {
    allowPrivateNetworks,
  });
  if (decision !== "allowed") {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
      ENDPOINT_REJECTED,
    );
  }
}

function fallbackApiKey(
  input: ResolveProviderConnectionCredentialInput,
): string {
  const envName = modelProviderEnvironmentName(input.provider);
  if (
    envName === undefined ||
    !environmentCredentialAuthorized(input, envName)
  ) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }
  const envKey = input.envApiKeys[input.provider]?.trim();
  if (envKey === undefined || envKey.length === 0) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }
  return envKey;
}

function environmentCredentialAuthorized(
  input: ResolveProviderConnectionCredentialInput,
  envName: string,
): boolean {
  return isExternalSecretAuthorized({
    authorization: input.externalSecretAuthorization ?? {
      grants: [],
      legacyUnscoped: false,
    },
    allowlist: input.allowlist ?? defaultExternalSecretAllowlist(),
    workspaceId: input.workspaceId,
    purpose: EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER,
    provider: input.provider,
    envName,
  });
}

async function resolveManaged(
  input: ResolveProviderConnectionCredentialInput,
): Promise<string> {
  const reference = input.credentialRef;
  if (
    input.managedCredentials === undefined ||
    reference === undefined ||
    reference.credentialId === undefined ||
    reference.credentialVersionId === undefined
  ) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }

  try {
    return await input.managedCredentials.resolve({
      workspaceId: input.workspaceId,
      credentialId: reference.credentialId as ManagedCredentialId,
      credentialVersionId:
        reference.credentialVersionId as ManagedCredentialVersionId,
      provider: input.provider,
      endpoint: input.endpoint,
      purpose: input.purpose,
    });
  } catch (error) {
    if (error instanceof ProviderCredentialEndpointRejectedError) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
        ENDPOINT_REJECTED,
      );
    }
    if (error instanceof ModelGatewayError) {
      throw error;
    }
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      CREDENTIALS_UNAVAILABLE,
    );
  }
}
