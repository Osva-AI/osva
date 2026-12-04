import { useMemo, useState } from "react";

import { ModelSetupDialog } from "../components/models/model-setup-dialog";
import type { ModelSetupResumeState } from "../components/models/model-setup-dialog";
import { ModelsConnectionList } from "../components/models/models-connection-list";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import {
  ModelsIconProvider,
  ModelsIconRefresh,
} from "../components/models/models-ui-icons";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button } from "../components/ui/button";
import { PageHeader } from "../components/ui/page-header";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import {
  connectionVersionsMapFromOverview,
  useModelConnectionsVersionsOverviewQuery,
} from "../hooks/use-model-connections-overview";
import { useModelProviderConnectionsListQuery } from "../hooks/use-models";
import {
  buildConnectionSetupResumeState,
  MODEL_PROVIDER_OPTIONS,
  resolveConnectionConfigurationStatus,
} from "../lib/model-guided-setup";
import { describeModelsWriteRoleRequirement } from "../lib/model-resource-presentation";
import { roleCanWriteControlPlaneResources } from "../lib/permissions";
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

  const connectionVersionsMap = useMemo(
    () => connectionVersionsMapFromOverview(versionsOverviewQuery.data),
    [versionsOverviewQuery.data],
  );

  if (workspaceId === undefined) {
    return <LoadingBlock label="Select a workspace to manage connections." />;
  }

  const connections = connectionsQuery.data?.connections ?? [];
  const isEmpty =
    !connectionsQuery.isLoading &&
    !connectionsQuery.isError &&
    connections.length === 0;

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
        return {
          connectionId: connection.id,
          name: connection.name,
          provider: connection.provider,
          status: resolveConnectionConfigurationStatus(versions),
          latestVersion: latest?.version,
          versionCount: versions.length,
        };
      }),
    [connectionVersionsMap, connections],
  );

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
        title="Provider connections"
        subtitle="Manage how OSVA connects to your AI providers."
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
            Save credential references and endpoints so OSVA can reach your AI
            providers.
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

      {!connectionsQuery.isLoading && connections.length > 0 ? (
        <section className="models-resource-section panel">
          <div className="models-list-toolbar models-list-toolbar--connections">
            <button
              type="button"
              className="button models-list-toolbar-refresh"
              data-testid="models-list-refresh"
              onClick={() => {
                void connectionsQuery.refetch();
                void versionsOverviewQuery.refetch();
              }}
              disabled={connectionsQuery.isFetching}
            >
              <ModelsIconRefresh className="models-list-toolbar-icon" />
              Refresh
            </button>
          </div>
          <ModelsConnectionList
            items={connectionListItems}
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
