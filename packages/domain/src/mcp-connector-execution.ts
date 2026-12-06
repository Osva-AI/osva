import type {
  McpConnectorExecutionConfig,
  WorkspaceId,
} from "@osva-ai/contracts";
import type { ConnectorVersion } from "./connector-version.js";

export function toMcpConnectorExecutionConfig(
  version: ConnectorVersion,
  workspaceId?: WorkspaceId,
): McpConnectorExecutionConfig {
  return {
    connectorVersionId: version.id,
    ...(workspaceId === undefined ? {} : { workspaceId }),
    transport: version.transport,
    transportConfig: version.transportConfig,
    auth: version.auth,
  };
}
