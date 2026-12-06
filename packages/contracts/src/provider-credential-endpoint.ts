import type { ModelProvider } from "./model-gateway.js";
import type { ModelProviderConnectionEndpoint } from "./model-provider-connection.js";

/**
 * Official provider API origins. Custom hosts require an explicit credential
 * endpoint grant and are not implied by a user-supplied base URL.
 */
export const OFFICIAL_MODEL_PROVIDER_HOSTS: Readonly<
  Record<ModelProvider, string>
> = {
  OPENAI: "api.openai.com",
  ANTHROPIC: "api.anthropic.com",
  GOOGLE_GEMINI: "generativelanguage.googleapis.com",
};

export const OFFICIAL_MODEL_PROVIDER_BASE_URLS: Readonly<
  Record<ModelProvider, string>
> = {
  OPENAI: "https://api.openai.com/v1",
  ANTHROPIC: "https://api.anthropic.com",
  GOOGLE_GEMINI: "https://generativelanguage.googleapis.com/v1beta",
};

const HTTPS_ENDPOINT_PATTERN = /^https:\/\/([^/?#]+)(?:[/?#]|$)/i;

export function isOfficialModelProviderEndpoint(
  provider: ModelProvider,
  baseUrl: string,
): boolean {
  const match = HTTPS_ENDPOINT_PATTERN.exec(baseUrl);
  const host = match?.[1];
  if (host === undefined || host.length === 0 || host.includes("@")) {
    return false;
  }
  if (host.startsWith("[")) {
    return false;
  }

  const colon = host.lastIndexOf(":");
  const hostname = colon === -1 ? host : host.slice(0, colon);
  const port = colon === -1 ? "" : host.slice(colon + 1);
  if (hostname.length === 0 || (port !== "" && port !== "443")) {
    return false;
  }

  return hostname.toLowerCase() === OFFICIAL_MODEL_PROVIDER_HOSTS[provider];
}

/** Absent endpoint uses the provider SDK's official origin. */
export function credentialEndpointRequiresExplicitAuthorization(
  provider: ModelProvider,
  endpoint: ModelProviderConnectionEndpoint | undefined,
): boolean {
  if (endpoint === undefined) {
    return false;
  }
  return !isOfficialModelProviderEndpoint(provider, endpoint.baseUrl);
}

export function officialModelProviderBaseUrl(provider: ModelProvider): string {
  return OFFICIAL_MODEL_PROVIDER_BASE_URLS[provider];
}

const CREDENTIAL_ENDPOINT_PATTERN = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?$/i;

/**
 * Canonical base URL for credential destination grants.
 * Query, fragment, and userinfo are rejected. Default ports are removed.
 */
export function normalizeProviderCredentialEndpoint(
  baseUrl: string,
): string | undefined {
  const match = CREDENTIAL_ENDPOINT_PATTERN.exec(baseUrl.trim());
  if (match === null) {
    return undefined;
  }
  const scheme = match[1]?.toLowerCase();
  const host = match[2];
  if (
    scheme === undefined ||
    host === undefined ||
    host.length === 0 ||
    host.includes("@") ||
    host.startsWith("[")
  ) {
    return undefined;
  }

  const colon = host.lastIndexOf(":");
  const hostname = colon === -1 ? host : host.slice(0, colon);
  const port = colon === -1 ? "" : host.slice(colon + 1);
  if (hostname.length === 0 || (port !== "" && !/^\d+$/.test(port))) {
    return undefined;
  }
  const omitPort =
    (scheme === "https" && port === "443") ||
    (scheme === "http" && port === "80");
  const hostPort =
    port === "" || omitPort
      ? hostname.toLowerCase()
      : `${hostname.toLowerCase()}:${port}`;
  let path = match[3] ?? "";
  if (path.length > 1) {
    path = path.replace(/\/+$/, "");
  }
  if (path === "/") {
    path = "";
  }
  return `${scheme}://${hostPort}${path}`;
}
