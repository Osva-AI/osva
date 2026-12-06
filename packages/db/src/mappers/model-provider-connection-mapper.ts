import type {
  ModelProvider,
  ModelProviderConnectionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { ModelProviderConnection } from "@osva/domain";

import type { modelProviderConnections } from "../schema/model-provider-connections.js";
import { toDomainDate } from "./timestamps.js";

type ModelProviderConnectionRow = typeof modelProviderConnections.$inferSelect;

export function modelProviderConnectionToRow(
  connection: ModelProviderConnection,
) {
  return {
    id: connection.id,
    workspaceId: connection.workspaceId,
    key: connection.key,
    name: connection.name,
    provider: connection.provider,
    status: connection.status,
    archivedAt: connection.archivedAt ?? null,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}

export function modelProviderConnectionFromRow(
  row: ModelProviderConnectionRow,
): ModelProviderConnection {
  return ModelProviderConnection.create({
    id: row.id as ModelProviderConnectionId,
    workspaceId: row.workspaceId as WorkspaceId,
    key: row.key,
    name: row.name,
    provider: row.provider as ModelProvider,
    status: row.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
    archivedAt:
      row.archivedAt === null || row.archivedAt === undefined
        ? undefined
        : toDomainDate(row.archivedAt),
    createdAt: toDomainDate(row.createdAt),
    updatedAt: toDomainDate(row.updatedAt),
  });
}
