import type {
  ConnectorAuthConfig,
  ConnectorVersionResourceV1,
  SecretResolutionContext,
  SecretResolver,
} from "@osva-ai/contracts";

export async function resolveConnectorAuthHeaders(
  auth: ConnectorAuthConfig | undefined,
  secretResolver: SecretResolver,
  context?: SecretResolutionContext,
): Promise<Record<string, string>> {
  if (auth === undefined) {
    return {};
  }

  if (auth.type === "BEARER") {
    const token = await secretResolver.resolve(auth.tokenSecret, context);
    return { Authorization: `Bearer ${token}` };
  }

  const value = await secretResolver.resolve(auth.valueSecret, context);
  return { [auth.headerName]: value };
}

export function connectorVersionRequiresSecrets(
  connectorVersion: ConnectorVersionResourceV1,
): boolean {
  return connectorVersion.auth !== undefined;
}
