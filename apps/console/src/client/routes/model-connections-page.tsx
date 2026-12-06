import { useMemo, useState } from "react";

import { ModelSetupDialog } from "../components/models/model-setup-dialog";
import type { ModelSetupResumeState } from "../components/models/model-setup-dialog";
import { describeModelUsage } from "../components/models/model-lifecycle-controls";
import { ModelsConnectionList } from "../components/models/models-connection-list";
import { ModelsListToolbar } from "../components/models/models-list-toolbar";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ModelsIconProvider } from "../components/models/models-ui-icons";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button } from "../components/ui/button";
import { PageHeader } from "../components/ui/page-header";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import {
  connectionVersionsMapFromOverview,
  useModelConnectionsVersionsOverviewQuery,
} from "../hooks/use-model-connections-overview";
import {
  useModelProviderConnectionsListQuery,
  useModelResourceUsageQuery,
} from "../hooks/use-models";
import {
  buildConnectionSetupResumeState,
  MODEL_PROVIDER_OPTIONS,
  resolveConnectionConfigurationStatus,
} from "../lib/model-guided-setup";
import { describeModelsWriteRoleRequirement } from "../lib/model-resource-presentation";
import {
  roleCanAdminControlPlaneResources,
  roleCanWriteControlPlaneResources,
} from "../lib/permissions";
import { useWorkspaceQueryScope } from "../hooks/use-workspace-query-scope";

export function ModelConnectionsPage() {
  const workspaceId = useWorkspaceQueryScope();
  const authQuery = useAuthContextQuery();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const versionsOverviewQuery = useModelConnectionsVersionsOverviewQuery();
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupResume, setSetupResume] = useState<
    ModelSetupResumeState | undefined
  >();
  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canAdmin =
    authQuery.data !== undefined &&
    roleCanAdminControlPlaneResources(authQuery.data.role);
  const usageQuery = useModelResourceUsageQuery();
  const [lifecycleFilter, setLifecycleFilter] = useState<
    "ACTIVE" | "ARCHIVED" | "ALL"
  >("ACTIVE");
  const [search, setSearch] = useState("");

  const connectionVersionsMap = useMemo(
    () => connectionVersionsMapFromOverview(versionsOverviewQuery.data),
    [versionsOverviewQuery.data],
  );

  const allConnections = connectionsQuery.data?.connections ?? [];
  const connections = allConnections.filter((connection) => {
    const lifecycleStatus = connection.status ?? "ACTIVE";
    if (lifecycleFilter !== "ALL" && lifecycleStatus !== lifecycleFilter) {
      return false;
    }
    const needle = search.trim().toLowerCase();
    if (needle.length === 0) {
      return true;
    }
    return (
      connection.name.toLowerCase().includes(needle) ||
      connection.key.toLowerCase().includes(needle) ||
      connection.provider.toLowerCase().includes(needle)
    );
  });
  const isEmpty =
    !connectionsQuery.isLoading &&
    !connectionsQuery.isError &&
    allConnections.length === 0;

  const connectionListItems = useMemo(
    () =>
      connections.map((connection) => {
        const versions = connectionVersionsMap.get(connection.id) ?? [];
        const latest =
          versions.length > 0
            ? versions.reduce((best, item) =>
                item.version > best.version ? item : best,
              )
            : undefined;
        const usage = usageQuery.data?.modelProviderConnections.find(
          (entry) => entry.id === connection.id,
        );
        const usageKnown =
          usageQuery.data?.complete === true && usage !== undefined;
        return {
          connectionId: connection.id,
          name: connection.name,
          provider: connection.provider,
          status: resolveConnectionConfigurationStatus(versions),
          latestVersion: latest?.version,
          versionCount: versions.length,
          lifecycleStatus: connection.status ?? "ACTIVE",
          usageLabel: describeModelUsage(
            usage,
            usageQuery.data?.complete === true,
            "models",
          ),
          deletable:
            usageKnown &&
            usage.currentCount === 0 &&
            usage.historicalCount === 0,
        };
      }),
    [connectionVersionsMap, connections, usageQuery.data],
  );

  if (workspaceId === undefined) {
    return <LoadingBlock label="Select a workspace to manage connections." />;
  }

  function openSetup(resume?: ModelSetupResumeState): void {
    setSetupResume(resume);
    setSetupOpen(true);
  }

  return (
    <div
      className="models-v2 page-stack activity-v2"
      data-testid="models-connections-page"
    >
      <PageHeader
        title="AI providers"
        subtitle="Connect your AI accounts and reuse them across multiple models."
        actions={
          <>
            {canWrite && !isEmpty ? (
              <Button
                type="button"
                variant="primary"
                className="models-soft-primary"
                onClick={() => openSetup()}
              >
                Connect provider
              </Button>
            ) : null}
          </>
        }
      />

      <ModelsSectionNav active="connections" />

      {!canWrite ? (
        <section className="activity-v2-degraded" role="status">
          <p className="activity-v2-degraded-title">Read-only access</p>
          <p className="muted">{describeModelsWriteRoleRequirement()}</p>
        </section>
      ) : null}

      {connectionsQuery.isLoading || versionsOverviewQuery.isLoading ? (
        <LoadingBlock label="Loading connections…" />
      ) : null}
      {connectionsQuery.isError ? (
        <ErrorState
          title="Failed to load connections"
          error={connectionsQuery.error}
        />
      ) : null}
      {versionsOverviewQuery.isError ? (
        <ErrorState
          title="Failed to load connection versions"
          error={versionsOverviewQuery.error}
        />
      ) : null}

      {isEmpty ? (
        <section
          className="models-onboarding panel"
          data-testid="models-connections-empty"
        >
          <div className="models-onboarding-icon-wrap" aria-hidden="true">
            <ModelsIconProvider className="models-onboarding-icon" />
          </div>
          <h2 className="models-onboarding-title">
            Connect your first AI provider
          </h2>
          <p className="muted models-onboarding-lead">
            Enter an API key for an AI account. OSVA encrypts it and can reuse
            the connection across models.
          </p>
          <div className="models-onboarding-logos" aria-hidden="true">
            {MODEL_PROVIDER_OPTIONS.map((option) => (
              <ProviderLogo key={option.id} provider={option.id} size="md" />
            ))}
          </div>
          {canWrite ? (
            <Button
              type="button"
              variant="primary"
              className="models-onboarding-primary models-soft-primary"
              onClick={() => openSetup()}
            >
              Connect provider
            </Button>
          ) : (
            <p className="muted">{describeModelsWriteRoleRequirement()}</p>
          )}
        </section>
      ) : null}

      {!connectionsQuery.isLoading && allConnections.length > 0 ? (
        <section className="models-resource-section panel">
          <ModelsListToolbar
            search={search}
            onSearchChange={setSearch}
            searchLabel="Search AI providers"
            searchPlaceholder="Search providers"
            providerFilter=""
            onProviderFilterChange={() => undefined}
            showProviderFilter={false}
            lifecycleFilter={lifecycleFilter}
            onLifecycleFilterChange={setLifecycleFilter}
            refreshing={connectionsQuery.isFetching}
            onRefresh={() => {
              void connectionsQuery.refetch();
              void versionsOverviewQuery.refetch();
              void usageQuery.refetch();
            }}
          />
          <ModelsConnectionList
            items={connectionListItems}
            canWrite={canWrite}
            canAdmin={canAdmin}
            onCompleteSetup={(connectionId) => {
              openSetup(buildConnectionSetupResumeState(connectionId));
            }}
          />
        </section>
      ) : null}

      <ModelSetupDialog
        open={setupOpen}
        mode="connection_only"
        resume={setupResume}
        onClose={() => {
          setSetupOpen(false);
          setSetupResume(undefined);
        }}
        onSaved={() => {
          void connectionsQuery.refetch();
          void versionsOverviewQuery.refetch();
        }}
      />
    </div>
  );
}
