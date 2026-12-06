import { useQuery } from "@tanstack/react-query";

import { workspaceScopedFetch } from "../lib/console-api";
import type { ModelProviderConnectionVersionResource } from "./use-models";
import { useModelProviderConnectionsListQuery } from "./use-models";
import { useWorkspaceQueryScope } from "./use-workspace-query-scope";

export interface ModelConnectionVersionsEntry {
  readonly connectionId: string;
  readonly versions: readonly ModelProviderConnectionVersionResource[];
}

export function useModelConnectionsVersionsOverviewQuery() {
  const workspaceId = useWorkspaceQueryScope();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const connections = connectionsQuery.data?.connections;

  return useQuery({
    queryKey: [
      "model-provider-connections",
      workspaceId,
      "versions-overview",
      connections?.map((c) => c.id).join(",") ?? "",
    ],
    enabled: workspaceId !== undefined && connections !== undefined,
    queryFn: async (): Promise<readonly ModelConnectionVersionsEntry[]> => {
      if (workspaceId === undefined || connections === undefined) {
        return [];
      }
      return Promise.all(
        connections.map(async (connection) => {
          const payload = await workspaceScopedFetch<{
            versions: ModelProviderConnectionVersionResource[];
          }>(
            workspaceId,
            `/api/v1/model-provider-connections/${encodeURIComponent(connection.id)}/versions`,
          );
          return {
            connectionId: connection.id,
            versions: payload.versions,
          };
        }),
      );
    },
  });
}

export function connectionVersionsMapFromOverview(
  entries: readonly ModelConnectionVersionsEntry[] | undefined,
): ReadonlyMap<string, readonly ModelProviderConnectionVersionResource[]> {
  const map = new Map<
    string,
    readonly ModelProviderConnectionVersionResource[]
  >();
  if (entries === undefined) {
    return map;
  }
  for (const entry of entries) {
    map.set(entry.connectionId, entry.versions);
  }
  return map;
}
