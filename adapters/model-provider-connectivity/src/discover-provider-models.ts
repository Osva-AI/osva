import { ANTHROPIC_MESSAGES_API_VERSION } from "@osva/adapters-model-anthropic";
import {
  geminiApiKeyHeaders,
  normalizeGeminiProviderBaseUrl,
} from "@osva/adapters-model-gemini";
import {
  credentialEndpointRequiresExplicitAuthorization,
  officialModelProviderBaseUrl,
  type ModelProvider,
  type ModelProviderConnectionEndpoint,
} from "@osva-ai/contracts";
import {
  classifyProviderOperatorFailure,
  type ModelProviderOperatorFailureKind,
  parseSanitizedProviderErrorBody,
  presentModelProviderOperatorFailure,
} from "@osva/domain";

const MAX_MODELS = 200;
const MAX_PAGES = 5;
const PAGE_SIZE = 100;
const REQUEST_TIMEOUT_MS = 15_000;

export type DiscoveredProviderModelCapability = "generate_text";

export interface DiscoveredProviderModel {
  readonly id: string;
  readonly displayName?: string;
  readonly capabilities?: readonly DiscoveredProviderModelCapability[];
}

export interface ProviderModelCatalog {
  readonly provider: ModelProvider;
  readonly models: readonly DiscoveredProviderModel[];
  readonly truncated: boolean;
  readonly catalogVerified: true;
  readonly inferenceVerified: false;
  readonly fetchedAt: string;
}

export type ProviderModelDiscoveryFailureCode =
  | "authentication_expired"
  | "authentication_invalid"
  | "authentication_rejected"
  | "insufficient_permissions"
  | "catalog_unsupported"
  | "quota"
  | "rate_limited"
  | "timeout"
  | "unavailable";

export class ProviderModelDiscoveryError extends Error {
  readonly code: ProviderModelDiscoveryFailureCode;

  constructor(code: ProviderModelDiscoveryFailureCode, message: string) {
    super(message);
    this.name = "ProviderModelDiscoveryError";
    this.code = code;
  }
}

/**
 * Lists models from the official provider catalog API.
 * A listed model is not proof that inference will succeed.
 * Credentials are sent with the same header authentication as execution.
 */
export async function discoverProviderModels(input: {
  readonly provider: ModelProvider;
  readonly apiKey: string;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly fetchImpl: typeof fetch;
  readonly signal?: AbortSignal;
  readonly now?: Date;
}): Promise<ProviderModelCatalog> {
  const custom = credentialEndpointRequiresExplicitAuthorization(
    input.provider,
    input.endpoint,
  );
  const models: DiscoveredProviderModel[] = [];
  let truncated = false;
  let pageToken: string | undefined;
  for (
    let page = 0;
    page < MAX_PAGES && models.length < MAX_MODELS;
    page += 1
  ) {
    const pageResult = await readCatalogPage({
      provider: input.provider,
      apiKey: input.apiKey,
      endpoint: input.endpoint,
      custom,
      fetchImpl: input.fetchImpl,
      signal: input.signal,
      pageToken,
    });
    for (const model of pageResult.models) {
      if (models.length >= MAX_MODELS) {
        truncated = true;
        break;
      }
      if (!models.some((existing) => existing.id === model.id)) {
        models.push(model);
      }
    }
    if (pageResult.nextPageToken === undefined) {
      break;
    }
    if (models.length >= MAX_MODELS) {
      truncated = true;
      break;
    }
    pageToken = pageResult.nextPageToken;
    if (page === MAX_PAGES - 1) {
      truncated = true;
    }
  }

  return {
    provider: input.provider,
    models,
    truncated,
    catalogVerified: true,
    inferenceVerified: false,
    fetchedAt: (input.now ?? new Date()).toISOString(),
  };
}

async function readCatalogPage(input: {
  readonly provider: ModelProvider;
  readonly apiKey: string;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly custom: boolean;
  readonly fetchImpl: typeof fetch;
  readonly signal?: AbortSignal;
  readonly pageToken?: string;
}): Promise<{
  readonly models: readonly DiscoveredProviderModel[];
  readonly nextPageToken?: string;
}> {
  const url = catalogUrl(input);
  const headers = catalogHeaders(input.provider, input.apiKey, input.endpoint);
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal =
    input.signal === undefined
      ? timeout
      : AbortSignal.any([input.signal, timeout]);
  let response: Response;
  try {
    response = await input.fetchImpl(url, { method: "GET", headers, signal });
  } catch (error) {
    if (isAbortError(error)) {
      const timeoutPresentation = presentModelProviderOperatorFailure(
        "network_or_timeout",
        "discovery",
      );
      throw new ProviderModelDiscoveryError(
        "timeout",
        timeoutPresentation.explanation,
      );
    }
    const networkPresentation = presentModelProviderOperatorFailure(
      "service_unavailable",
      "discovery",
    );
    throw new ProviderModelDiscoveryError(
      "unavailable",
      networkPresentation.explanation,
    );
  }

  if (
    input.custom &&
    !response.ok &&
    (response.status === 404 ||
      response.status === 405 ||
      response.status === 501)
  ) {
    throw new ProviderModelDiscoveryError(
      "catalog_unsupported",
      presentModelProviderOperatorFailure("catalog_unsupported", "discovery")
        .explanation,
    );
  }

  if (!response.ok) {
    throw await discoveryHttpFailure({
      provider: input.provider,
      custom: input.custom,
      response,
    });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw unsupportedOrUnavailable(input.custom);
  }
  const parsed = parseCatalogPage(input.provider, body);
  if (parsed === undefined) {
    throw unsupportedOrUnavailable(input.custom);
  }
  return parsed;
}

function catalogUrl(input: {
  readonly provider: ModelProvider;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly pageToken?: string;
}): string {
  const base = (
    input.endpoint?.baseUrl ?? officialModelProviderBaseUrl(input.provider)
  ).replace(/\/+$/, "");
  if (input.provider === "ANTHROPIC") {
    const official = !credentialEndpointRequiresExplicitAuthorization(
      input.provider,
      input.endpoint,
    );
    const path = official ? "/v1/models" : "/models";
    const url = new URL(`${base}${path}`);
    url.searchParams.set("limit", String(PAGE_SIZE));
    if (input.pageToken !== undefined) {
      url.searchParams.set("after_id", input.pageToken);
    }
    return url.toString();
  }
  if (input.provider === "GOOGLE_GEMINI") {
    const root = normalizeGeminiProviderBaseUrl(base);
    const url = new URL(`${root}/models`);
    url.searchParams.set("pageSize", String(PAGE_SIZE));
    if (input.pageToken !== undefined) {
      url.searchParams.set("pageToken", input.pageToken);
    }
    return url.toString();
  }
  const url = new URL(`${base}/models`);
  return url.toString();
}

function catalogHeaders(
  provider: ModelProvider,
  apiKey: string,
  endpoint: ModelProviderConnectionEndpoint | undefined,
): Record<string, string> {
  if (provider === "GOOGLE_GEMINI") {
    return geminiApiKeyHeaders(apiKey);
  }
  if (provider === "ANTHROPIC") {
    const headers: Record<string, string> = {
      authorization: `Bearer ${apiKey}`,
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_MESSAGES_API_VERSION,
    };
    const workspaceId = endpoint?.anthropicWorkspaceId?.trim();
    if (workspaceId !== undefined && workspaceId.length > 0) {
      headers["anthropic-workspace-id"] = workspaceId;
    }
    return headers;
  }
  return { authorization: `Bearer ${apiKey}` };
}

function parseCatalogPage(
  provider: ModelProvider,
  body: unknown,
):
  | {
      readonly models: readonly DiscoveredProviderModel[];
      readonly nextPageToken?: string;
    }
  | undefined {
  if (body === null || typeof body !== "object") {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  if (provider === "GOOGLE_GEMINI") {
    if (!Array.isArray(record.models)) {
      return undefined;
    }
    const models = record.models.flatMap((entry) => {
      const model = geminiModel(entry);
      return model === undefined ? [] : [model];
    });
    const next =
      typeof record.nextPageToken === "string" &&
      record.nextPageToken.length > 0
        ? record.nextPageToken
        : undefined;
    return { models, nextPageToken: next };
  }
  if (!Array.isArray(record.data)) {
    return undefined;
  }
  const models = record.data.flatMap((entry) => {
    const model =
      provider === "ANTHROPIC" ? anthropicModel(entry) : openAiModel(entry);
    return model === undefined ? [] : [model];
  });
  if (provider !== "ANTHROPIC" || record.has_more !== true) {
    return { models };
  }
  const next =
    typeof record.last_id === "string" && record.last_id.length > 0
      ? record.last_id
      : undefined;
  return { models, nextPageToken: next };
}

function openAiModel(entry: unknown): DiscoveredProviderModel | undefined {
  if (entry === null || typeof entry !== "object") {
    return undefined;
  }
  const id = (entry as { id?: unknown }).id;
  if (typeof id !== "string" || id.trim().length === 0) {
    return undefined;
  }
  return { id: id.trim() };
}

function anthropicModel(entry: unknown): DiscoveredProviderModel | undefined {
  if (entry === null || typeof entry !== "object") {
    return undefined;
  }
  const record = entry as { id?: unknown; display_name?: unknown };
  if (typeof record.id !== "string" || record.id.trim().length === 0) {
    return undefined;
  }
  const displayName =
    typeof record.display_name === "string" &&
    record.display_name.trim().length > 0
      ? record.display_name.trim()
      : undefined;
  return {
    id: record.id.trim(),
    ...(displayName === undefined ? {} : { displayName }),
  };
}

function geminiModel(entry: unknown): DiscoveredProviderModel | undefined {
  if (entry === null || typeof entry !== "object") {
    return undefined;
  }
  const record = entry as {
    name?: unknown;
    displayName?: unknown;
    supportedGenerationMethods?: unknown;
  };
  if (typeof record.name !== "string" || record.name.trim().length === 0) {
    return undefined;
  }
  const raw = record.name.trim();
  const id = raw.startsWith("models/") ? raw.slice("models/".length) : raw;
  if (id.length === 0) {
    return undefined;
  }
  const displayName =
    typeof record.displayName === "string" &&
    record.displayName.trim().length > 0
      ? record.displayName.trim()
      : undefined;
  const capabilities =
    Array.isArray(record.supportedGenerationMethods) &&
    record.supportedGenerationMethods.includes("generateContent")
      ? (["generate_text"] as const)
      : undefined;
  return {
    id,
    ...(displayName === undefined ? {} : { displayName }),
    ...(capabilities === undefined ? {} : { capabilities }),
  };
}

function unsupportedOrUnavailable(
  custom: boolean,
): ProviderModelDiscoveryError {
  const kind = custom ? "catalog_unsupported" : "unknown";
  return new ProviderModelDiscoveryError(
    custom ? "catalog_unsupported" : "unavailable",
    presentModelProviderOperatorFailure(kind, "discovery").explanation,
  );
}

async function discoveryHttpFailure(input: {
  readonly provider: ModelProvider;
  readonly custom: boolean;
  readonly response: Response;
}): Promise<ProviderModelDiscoveryError> {
  let body: unknown;
  try {
    body = await input.response.json();
  } catch {
    body = undefined;
  }
  const parsed = parseSanitizedProviderErrorBody(body);
  const kind = classifyProviderOperatorFailure({
    provider: input.provider,
    httpStatus: input.response.status,
    providerErrorType: parsed.providerErrorType,
    providerErrorCode: parsed.providerErrorCode,
  });
  const code = discoveryCodeForKind(kind);
  const presentation = presentModelProviderOperatorFailure(kind, "discovery");
  return new ProviderModelDiscoveryError(code, presentation.explanation);
}

function discoveryCodeForKind(
  kind: ModelProviderOperatorFailureKind,
): ProviderModelDiscoveryFailureCode {
  switch (kind) {
    case "api_key_expired":
      return "authentication_expired";
    case "api_key_invalid":
      return "authentication_invalid";
    case "credential_rejected":
      return "authentication_rejected";
    case "insufficient_permissions":
      return "insufficient_permissions";
    case "quota_exhausted":
      return "quota";
    case "rate_limited":
      return "rate_limited";
    case "catalog_unsupported":
      return "catalog_unsupported";
    case "network_or_timeout":
      return "timeout";
    case "service_unavailable":
    case "model_unavailable":
    case "model_not_found":
    case "unknown":
    default:
      return "unavailable";
  }
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

export const PROVIDER_MODEL_CATALOG_LIMITS = {
  maxModels: MAX_MODELS,
  maxPages: MAX_PAGES,
} as const;

const CATALOG_TTL_MS = 60_000;
const CATALOG_MAX_ENTRIES = 64;
const CATALOG_REFRESH_COOLDOWN_MS = 5_000;

export function providerModelCatalogCacheKey(input: {
  readonly workspaceId: string;
  readonly connectionVersionId: string;
  readonly credentialIdentity: string;
  readonly endpointIdentity: string;
}): string {
  return [
    input.workspaceId,
    input.connectionVersionId,
    input.credentialIdentity,
    input.endpointIdentity,
  ].join("\n");
}

/**
 * Short-lived catalog cache. Entries never contain API keys.
 * Isolation is by workspace, connection version, credential version, and endpoint.
 */
export class ProviderModelCatalogCache {
  private readonly entries = new Map<
    string,
    { readonly catalog: ProviderModelCatalog; readonly storedAt: number }
  >();

  constructor(
    private readonly ttlMs = CATALOG_TTL_MS,
    private readonly maxEntries = CATALOG_MAX_ENTRIES,
    private readonly refreshCooldownMs = CATALOG_REFRESH_COOLDOWN_MS,
  ) {}

  get(key: string, now: number): ProviderModelCatalog | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }
    if (now - entry.storedAt > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.catalog;
  }

  withinRefreshCooldown(key: string, now: number): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && now - entry.storedAt < this.refreshCooldownMs;
  }

  set(key: string, catalog: ProviderModelCatalog, now: number): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, { catalog, storedAt: now });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}
