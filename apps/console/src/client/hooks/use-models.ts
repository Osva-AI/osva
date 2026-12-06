import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  workspaceScopedFetch,
  workspaceMutationFetch,
} from "../lib/console-api";
import { useWorkspaceQueryScope } from "./use-workspace-query-scope";

export interface ModelProfileResource {
  readonly id: string;
  readonly workspaceId: string;
  readonly key: string;
  readonly name: string;
  readonly status?: "ACTIVE" | "ARCHIVED";
  readonly archivedAt?: string;
  readonly createdAt: string;
}

export interface ModelProfileVersionVerificationResource {
  readonly outcome: "TESTING" | "READY" | "FAILED";
  readonly checkedAt: string;
  readonly lastSuccessAt?: string;
  readonly failureCode?: string;
  readonly diagnostics?: {
    readonly summary?: string;
    readonly providerCode?: string;
  };
  readonly bindingConnectionVersionId: string;
  readonly bindingCredentialVersionId?: string;
  readonly appliesToCurrentBinding: boolean;
  readonly credentialUsable: boolean;
}

export interface ModelProfileVersionResource {
  readonly id: string;
  readonly modelProfileId: string;
  readonly version: number;
  readonly provider: string;
  readonly model: string;
  readonly modelProviderConnectionVersionId?: string;
  readonly createdAt: string;
  readonly verification?: ModelProfileVersionVerificationResource;
}

export interface ModelProviderConnectionResource {
  readonly id: string;
  readonly workspaceId: string;
  readonly key: string;
  readonly name: string;
  readonly provider: string;
  readonly status?: "ACTIVE" | "ARCHIVED";
  readonly archivedAt?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ModelResourceUsageCount {
  readonly id: string;
  readonly currentCount: number;
  readonly historicalCount: number;
}

export interface ModelResourceUsageSummary {
  readonly complete: boolean;
  readonly modelProfiles: readonly ModelResourceUsageCount[];
  readonly modelProviderConnections: readonly ModelResourceUsageCount[];
}

export interface ModelResourceDependencySample {
  readonly kind: string;
  readonly usage: "current" | "historical";
  readonly id: string;
  readonly label?: string;
}

export interface ModelResourceDependencyReport {
  readonly complete: true;
  readonly currentCount: number;
  readonly historicalCount: number;
  readonly deletable: boolean;
  readonly samples: readonly ModelResourceDependencySample[];
  readonly retainedCredentials: readonly {
    readonly credentialId: string;
    readonly credentialVersionIds: readonly string[];
    readonly unusedAfterDeletion: boolean;
  }[];
}

export interface ModelProviderConnectionVersionVerificationResource {
  readonly kind: "ACCOUNT" | "INFERENCE";
  readonly outcome: "TESTING" | "READY" | "FAILED";
  readonly checkedAt: string;
  readonly lastSuccessAt?: string;
  readonly failureCode?: string;
  readonly diagnostics?: {
    readonly summary?: string;
    readonly providerCode?: string;
  };
  readonly bindingCredentialVersionId?: string;
  readonly testedModel?: string;
  readonly credentialUsable: boolean;
}

export interface ModelProviderConnectionVersionResource {
  readonly id: string;
  readonly connectionId: string;
  readonly version: number;
  readonly provider: string;
  readonly endpoint?: {
    readonly baseUrl: string;
    readonly allowPrivateNetworks?: boolean;
  };
  readonly credential?: {
    readonly configured: true;
    readonly source?: "managed";
    readonly credentialId?: string;
    readonly credentialVersionId?: string;
  };
  readonly createdAt: string;
  readonly verification?: ModelProviderConnectionVersionVerificationResource;
}

export function useModelProfilesListQuery() {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-profiles", workspaceId, "list"],
    enabled: workspaceId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<{ modelProfiles: ModelProfileResource[] }>(
        workspaceId,
        "/api/v1/model-profiles",
      ),
  });
}

export function useCreateModelProfileMutation() {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  return useMutation({
    mutationFn: (body: { readonly key: string; readonly name: string }) =>
      workspaceMutationFetch<ModelProfileResource>("/api/v1/model-profiles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["model-profiles", workspaceId],
      });
    },
  });
}

export function useModelProfileVersionsQuery(
  modelProfileId: string | undefined,
) {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-profiles", workspaceId, modelProfileId, "versions"],
    enabled: workspaceId !== undefined && modelProfileId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<{ versions: ModelProfileVersionResource[] }>(
        workspaceId,
        `/api/v1/model-profiles/${encodeURIComponent(modelProfileId ?? "")}/versions`,
      ),
  });
}

export function useModelProviderConnectionsListQuery() {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-provider-connections", workspaceId, "list"],
    enabled: workspaceId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<{ connections: ModelProviderConnectionResource[] }>(
        workspaceId,
        "/api/v1/model-provider-connections",
      ),
  });
}

export function useModelProviderConnectionVersionsQuery(
  connectionId: string | undefined,
) {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: [
      "model-provider-connections",
      workspaceId,
      connectionId,
      "versions",
    ],
    enabled: workspaceId !== undefined && connectionId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<{
        versions: ModelProviderConnectionVersionResource[];
      }>(
        workspaceId,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId ?? "")}/versions`,
      ),
  });
}

export function useCreateModelProviderConnectionMutation() {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  return useMutation({
    mutationFn: (body: {
      readonly key: string;
      readonly name: string;
      readonly provider: string;
    }) =>
      workspaceScopedFetch<ModelProviderConnectionResource>(
        workspaceId,
        "/api/v1/model-provider-connections",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["model-provider-connections", workspaceId],
      });
    },
  });
}

export function useAppendModelProviderConnectionVersionMutation(
  connectionId: string,
) {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  return useMutation({
    mutationFn: (body: {
      readonly endpoint?: {
        readonly baseUrl: string;
        readonly allowPrivateNetworks?: boolean;
        readonly authorizeCredentialUse?: boolean;
      };
      readonly credentialRef?: {
        readonly key: string;
        readonly source?: "environment" | "managed";
        readonly credentialId?: string;
        readonly credentialVersionId?: string;
      };
    }) =>
      workspaceScopedFetch<ModelProviderConnectionVersionResource>(
        workspaceId,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["model-provider-connections", workspaceId],
      });
    },
  });
}

export function useTestModelProviderConnectionVersionMutation(
  connectionId: string,
  connectionVersionId: string,
) {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  return useMutation({
    mutationFn: (body: {
      readonly model?: string;
      readonly modelProfileVersionId?: string;
    }) =>
      workspaceMutationFetch<{
        status: "READY" | "FAILED";
        checkedAt: string;
        code?: string;
      }>(
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["model-profiles", workspaceId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["model-provider-connections", workspaceId],
      });
    },
  });
}

export interface DiscoveredProviderModel {
  readonly id: string;
  readonly displayName?: string;
  readonly capabilities?: readonly ["generate_text"] | readonly string[];
}

export interface ProviderModelCatalog {
  readonly provider: string;
  readonly models: readonly DiscoveredProviderModel[];
  readonly truncated: boolean;
  readonly catalogVerified: true;
  readonly inferenceVerified: false;
  readonly fetchedAt: string;
}

export function useProviderModelCatalogQuery(input: {
  readonly connectionId: string | undefined;
  readonly connectionVersionId: string | undefined;
  readonly refreshNonce: number;
  readonly enabled: boolean;
}) {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: [
      "provider-model-catalog",
      workspaceId,
      input.connectionId,
      input.connectionVersionId,
      input.refreshNonce,
    ],
    enabled:
      input.enabled &&
      workspaceId !== undefined &&
      (input.connectionId?.length ?? 0) > 0 &&
      (input.connectionVersionId?.length ?? 0) > 0,
    queryFn: () => {
      const refresh = input.refreshNonce > 0 ? "?refresh=true" : "";
      return workspaceScopedFetch<ProviderModelCatalog>(
        workspaceId,
        `/api/v1/model-provider-connections/${encodeURIComponent(input.connectionId ?? "")}/versions/${encodeURIComponent(input.connectionVersionId ?? "")}/models${refresh}`,
      );
    },
  });
}

export function useAppendModelProfileVersionMutation(modelProfileId: string) {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  return useMutation({
    mutationFn: (body: {
      readonly provider: string;
      readonly model: string;
      readonly modelProviderConnectionVersionId?: string;
    }) =>
      workspaceScopedFetch<ModelProfileVersionResource>(
        workspaceId,
        `/api/v1/model-profiles/${encodeURIComponent(modelProfileId)}/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["model-profiles", workspaceId],
      });
    },
  });
}

export interface ModelBindingReadinessResource {
  readonly connectionCount: number;
  readonly profileCount: number;
  readonly hasBoundProfileVersion: boolean;
  readonly profileVersions: ReadonlyArray<{
    readonly profileId: string;
    readonly versions: readonly ModelProfileVersionResource[];
  }>;
}

export function useModelBindingReadinessQuery() {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-profiles", workspaceId, "binding-readiness"],
    enabled: workspaceId !== undefined,
    queryFn: async (): Promise<ModelBindingReadinessResource> => {
      const [connections, profiles] = await Promise.all([
        workspaceScopedFetch<{
          connections: ModelProviderConnectionResource[];
        }>(workspaceId, "/api/v1/model-provider-connections"),
        workspaceScopedFetch<{ modelProfiles: ModelProfileResource[] }>(
          workspaceId,
          "/api/v1/model-profiles",
        ),
      ]);
      const profileVersions: Array<{
        readonly profileId: string;
        readonly versions: readonly ModelProfileVersionResource[];
      }> = [];
      let hasBoundProfileVersion = false;
      for (const profile of profiles.modelProfiles) {
        const versions = await workspaceScopedFetch<{
          versions: ModelProfileVersionResource[];
        }>(
          workspaceId,
          `/api/v1/model-profiles/${encodeURIComponent(profile.id)}/versions`,
        );
        profileVersions.push({
          profileId: profile.id,
          versions: versions.versions,
        });
        if (
          !hasBoundProfileVersion &&
          versions.versions.some(
            (version) =>
              version.modelProviderConnectionVersionId !== undefined &&
              version.modelProviderConnectionVersionId.length > 0,
          )
        ) {
          hasBoundProfileVersion = true;
        }
      }
      return {
        connectionCount: connections.connections.length,
        profileCount: profiles.modelProfiles.length,
        hasBoundProfileVersion,
        profileVersions,
      };
    },
  });
}

export function useModelResourceUsageQuery() {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-resource-usage", workspaceId],
    enabled: workspaceId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<ModelResourceUsageSummary>(
        workspaceId,
        "/api/v1/model-resource-dependencies",
      ),
  });
}

export function useModelProfileDependenciesQuery(
  modelProfileId: string | undefined,
) {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-profile-dependencies", workspaceId, modelProfileId],
    enabled: workspaceId !== undefined && modelProfileId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<ModelResourceDependencyReport>(
        workspaceId,
        `/api/v1/model-profiles/${encodeURIComponent(modelProfileId ?? "")}/dependencies`,
      ),
  });
}

export function useModelConnectionDependenciesQuery(
  connectionId: string | undefined,
) {
  const workspaceId = useWorkspaceQueryScope();
  return useQuery({
    queryKey: ["model-connection-dependencies", workspaceId, connectionId],
    enabled: workspaceId !== undefined && connectionId !== undefined,
    queryFn: () =>
      workspaceScopedFetch<ModelResourceDependencyReport>(
        workspaceId,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId ?? "")}/dependencies`,
      ),
  });
}

function useInvalidateModelResources() {
  const workspaceId = useWorkspaceQueryScope();
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({
      queryKey: ["model-profiles", workspaceId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["model-provider-connections", workspaceId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["model-resource-usage", workspaceId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["model-profile-dependencies", workspaceId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["model-connection-dependencies", workspaceId],
    });
  };
}

export function useRenameModelProfileMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (input: { readonly id: string; readonly name: string }) =>
      workspaceMutationFetch(
        `/api/v1/model-profiles/${encodeURIComponent(input.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: input.name }),
        },
      ),
    onSuccess: invalidate,
  });
}

export function useArchiveModelProfileMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-profiles/${encodeURIComponent(id)}/archive`,
        { method: "POST" },
      ),
    onSuccess: invalidate,
  });
}

export function useRestoreModelProfileMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-profiles/${encodeURIComponent(id)}/restore`,
        { method: "POST" },
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteModelProfileMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-profiles/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      ),
    onSuccess: invalidate,
  });
}

export function useRenameModelConnectionMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (input: { readonly id: string; readonly name: string }) =>
      workspaceMutationFetch(
        `/api/v1/model-provider-connections/${encodeURIComponent(input.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: input.name }),
        },
      ),
    onSuccess: invalidate,
  });
}

export function useArchiveModelConnectionMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-provider-connections/${encodeURIComponent(id)}/archive`,
        { method: "POST" },
      ),
    onSuccess: invalidate,
  });
}

export function useRestoreModelConnectionMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-provider-connections/${encodeURIComponent(id)}/restore`,
        { method: "POST" },
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteModelConnectionMutation() {
  const invalidate = useInvalidateModelResources();
  return useMutation({
    mutationFn: (id: string) =>
      workspaceMutationFetch(
        `/api/v1/model-provider-connections/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      ),
    onSuccess: invalidate,
  });
}
