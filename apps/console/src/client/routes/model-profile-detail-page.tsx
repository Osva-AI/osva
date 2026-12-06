import { Activity, Box, History, Settings2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { AdvancedSettingsDisclosure } from "../components/models/advanced-settings-disclosure";
import { ConnectivityResultPanel } from "../components/models/connectivity-result-panel";
import {
  ModelDependencySection,
  ModelLifecycleMenu,
} from "../components/models/model-lifecycle-controls";
import {
  ModelResourceBreadcrumb,
  ModelResourceDetailCard,
  ModelResourceDetailPage,
  ModelResourceHeader,
  ModelResourceMetadataGrid,
} from "../components/models/model-resource-detail-layout";
import { ModelProfileUpdateDialog } from "../components/models/model-profile-update-dialog";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button } from "../components/ui/button";
import { DataTableRegion } from "../components/ui/data-table-region";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import { useModelDetailSectionFocus } from "../hooks/use-model-detail-section-focus";
import {
  useModelProfileDependenciesQuery,
  useModelProfileVersionsQuery,
  useModelProfilesListQuery,
  useModelProviderConnectionsListQuery,
  useModelProviderConnectionVersionsQuery,
  useTestModelProviderConnectionVersionMutation,
} from "../hooks/use-models";
import { workspaceScopedFetch } from "../lib/console-api";
import { useWorkspaceQueryScope } from "../hooks/use-workspace-query-scope";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
} from "../lib/operator-diagnostics";
import { describeModelConnectivityFailure } from "../lib/model-provider-operator-errors";
import type { OperatorGuidance } from "../lib/operator-diagnostics";
import {
  resolveLatestProfileVersion,
  resolveProfileConfigurationStatus,
} from "../lib/model-guided-setup";
import {
  describeModelOperationalStatus,
  formatLastVerifiedLabel,
  resolveProfileOperationalStatusFromVersions,
} from "../lib/model-operational-status";
import {
  describeModelsWriteRoleRequirement,
  formatModelProviderLabel,
} from "../lib/model-resource-presentation";
import {
  roleCanAdminControlPlaneResources,
  roleCanExecuteControlPlaneActions,
  roleCanWriteControlPlaneResources,
} from "../lib/permissions";
import { ConsoleApiError } from "../lib/console-api";
import type { ModelProviderOperatorActionId } from "../lib/operator-diagnostics";

export function ModelProfileDetailPage() {
  const { modelProfileId } = useParams<{ modelProfileId: string }>();
  const workspaceId = useWorkspaceQueryScope();
  const authQuery = useAuthContextQuery();
  const profilesQuery = useModelProfilesListQuery();
  const versionsQuery = useModelProfileVersionsQuery(modelProfileId);
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const navigate = useNavigate();
  const { usageSectionRef, focusUsageSection } = useModelDetailSectionFocus();
  const [updateOpen, setUpdateOpen] = useState(false);
  const [testGuidance, setTestGuidance] = useState<
    OperatorGuidance | undefined
  >();

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canExecute =
    authQuery.data !== undefined &&
    roleCanExecuteControlPlaneActions(authQuery.data.role);
  const canAdmin =
    authQuery.data !== undefined &&
    roleCanAdminControlPlaneResources(authQuery.data.role);
  const dependenciesQuery = useModelProfileDependenciesQuery(modelProfileId);

  if (modelProfileId === undefined) {
    return (
      <ErrorState
        title="Invalid route"
        error={new Error("Missing modelProfileId.")}
      />
    );
  }

  const profile = profilesQuery.data?.modelProfiles.find(
    (item) => item.id === modelProfileId,
  );
  const versions = versionsQuery.data?.versions ?? [];
  const latestVersion = useMemo(
    () => resolveLatestProfileVersion(versions),
    [versions],
  );
  const configurationStatus = resolveProfileConfigurationStatus(versions);
  const operationalStatus = resolveProfileOperationalStatusFromVersions({
    versions,
    lifecycleStatus: profile?.status ?? "ACTIVE",
  });
  const statusLabel = describeModelOperationalStatus(operationalStatus);
  const verification = latestVersion?.verification;
  const lastTested =
    verification?.appliesToCurrentBinding === true
      ? verification.checkedAt
      : undefined;
  const lastSuccess =
    verification?.appliesToCurrentBinding === true
      ? verification.lastSuccessAt
      : undefined;

  const connectionVersionId =
    latestVersion?.modelProviderConnectionVersionId ?? "";
  const [connectionIdForVersion, setConnectionIdForVersion] = useState<
    string | undefined
  >();
  useEffect(() => {
    const versionId = connectionVersionId.trim();
    if (versionId.length === 0) {
      setConnectionIdForVersion(undefined);
      return;
    }
    const list = connectionsQuery.data?.connections ?? [];
    if (list.length === 0 || workspaceId === undefined) {
      return;
    }
    let cancelled = false;
    void (async () => {
      for (const connection of list) {
        const body = await workspaceScopedFetch<{
          versions: Array<{ id: string }>;
        }>(
          workspaceId,
          `/api/v1/model-provider-connections/${encodeURIComponent(connection.id)}/versions`,
        );
        if (cancelled) {
          return;
        }
        if (body.versions.some((v) => v.id === versionId)) {
          setConnectionIdForVersion(connection.id);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connectionVersionId, connectionsQuery.data?.connections, workspaceId]);
  useModelProviderConnectionVersionsQuery(connectionIdForVersion);
  const boundConnectionMeta = connectionsQuery.data?.connections.find(
    (c) => c.id === connectionIdForVersion,
  );
  const boundConnectionArchived = boundConnectionMeta?.status === "ARCHIVED";

  const testMutation = useTestModelProviderConnectionVersionMutation(
    connectionIdForVersion ?? "",
    connectionVersionId,
  );

  const showCompleteSetup =
    configurationStatus !== "configured" && canWrite && profile !== undefined;

  function refresh(): void {
    void versionsQuery.refetch();
    void connectionsQuery.refetch();
  }

  function handleConnectivityAction(
    action: ModelProviderOperatorActionId,
  ): void {
    if (action === "update_api_key" && connectionIdForVersion !== undefined) {
      void navigate(
        `/models/connections/${encodeURIComponent(connectionIdForVersion)}?updateKey=1`,
      );
      return;
    }
    if (action === "change_model") {
      setUpdateOpen(true);
      return;
    }
    if (action === "retry") {
      void runConnectivityTest();
    }
  }

  async function runConnectivityTest(): Promise<void> {
    if (latestVersion === undefined || connectionIdForVersion === undefined) {
      return;
    }
    setTestGuidance(undefined);
    try {
      const result = await testMutation.mutateAsync({
        modelProfileVersionId: latestVersion.id,
      });
      setTestGuidance(
        describeModelConnectivityResult({
          status: result.status,
          code: result.code,
        }),
      );
      refresh();
    } catch (error: unknown) {
      setTestGuidance(
        describeConsoleApiError(error, "model_connectivity") ?? {
          title: "Connectivity test failed",
          explanation:
            error instanceof ConsoleApiError
              ? error.message
              : error instanceof Error
                ? error.message
                : "Unexpected error.",
          nextSteps: ["Review provider connection credentials, then retest."],
          severity: "error",
          recoverable: true,
        },
      );
      refresh();
    }
  }

  const connectivityOutcome = testMutation.isPending
    ? "testing"
    : verification?.appliesToCurrentBinding === true &&
        verification.outcome === "READY"
      ? "passed"
      : verification?.appliesToCurrentBinding === true &&
          verification.outcome === "FAILED"
        ? "failed"
        : "not_tested";

  const verificationGuidance =
    testGuidance ??
    (verification?.appliesToCurrentBinding === true &&
    verification.outcome === "FAILED"
      ? describeModelConnectivityFailure({
          code: verification.failureCode,
        })
      : undefined);

  return (
    <ModelResourceDetailPage>
      <div
        className="models-v2 activity-v2"
        data-testid="models-profile-detail-page"
      >
        <ModelsSectionNav active="profiles" />

        {!canWrite ? (
          <section className="activity-v2-degraded panel" role="status">
            <p className="activity-v2-degraded-title">Read-only access</p>
            <p className="muted">{describeModelsWriteRoleRequirement()}</p>
          </section>
        ) : null}

        {versionsQuery.isLoading ? (
          <LoadingBlock label="Loading model configuration…" />
        ) : null}
        {versionsQuery.isError ? (
          <ErrorState
            title="Failed to load profile versions"
            error={versionsQuery.error}
          />
        ) : null}

        {versionsQuery.data !== undefined ? (
          <>
            <ModelResourceHeader
              breadcrumb={
                <ModelResourceBreadcrumb
                  parentLabel="Models"
                  parentTo="/models"
                  currentLabel={profile?.name ?? "Model"}
                />
              }
              logo={
                latestVersion?.provider !== undefined ? (
                  <ProviderLogo provider={latestVersion.provider} size="lg" />
                ) : (
                  <span className="models-resource-header-logo-fallback">
                    <Box size={22} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                )
              }
              title={profile?.name ?? "Model"}
              statusBadge={
                <span
                  className={`models-status-pill models-status-pill-${operationalStatus}`}
                  data-status={operationalStatus}
                >
                  {statusLabel}
                </span>
              }
              subtitle="Saved model configuration used by agents at publish time."
              secondaryAction={
                showCompleteSetup ? (
                  <Link
                    className="button button-secondary"
                    to={`/models?setup=1&profile=${encodeURIComponent(modelProfileId)}`}
                  >
                    Complete setup
                  </Link>
                ) : canWrite &&
                  configurationStatus === "configured" &&
                  operationalStatus !== "archived" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setUpdateOpen(true)}
                  >
                    <Settings2
                      size={16}
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    Update configuration
                  </Button>
                ) : null
              }
              primaryAction={
                canWrite &&
                configurationStatus === "configured" &&
                operationalStatus !== "archived" &&
                canExecute ? (
                  <Button
                    type="button"
                    variant="primary"
                    loading={testMutation.isPending}
                    onClick={() => void runConnectivityTest()}
                  >
                    {operationalStatus === "test_failed"
                      ? "Retest model"
                      : "Test model"}
                  </Button>
                ) : null
              }
              menu={
                profile !== undefined ? (
                  <ModelLifecycleMenu
                    kind="model"
                    id={profile.id}
                    name={profile.name}
                    lifecycleStatus={profile.status}
                    canWrite={canWrite}
                    canAdmin={canAdmin}
                    deletable={dependenciesQuery.data?.deletable === true}
                    manageTo={`/models/${profile.id}`}
                    includeManageLink={false}
                    detailMenu
                    onViewDependencies={focusUsageSection}
                  />
                ) : null
              }
            />

            <ModelResourceDetailCard
              icon={<Box size={20} strokeWidth={1.85} />}
              title="Configuration overview"
            >
              <ModelResourceMetadataGrid
                items={[
                  {
                    label: "Display name",
                    value: profile?.name ?? "—",
                  },
                  {
                    label: "AI model name",
                    value: latestVersion?.model ?? "—",
                  },
                  {
                    label: "Model identifier",
                    value: (
                      <span className="mono">
                        {latestVersion?.model ?? "Not saved yet"}
                      </span>
                    ),
                  },
                  {
                    label: "Provider",
                    value:
                      latestVersion?.provider !== undefined
                        ? formatModelProviderLabel(latestVersion.provider)
                        : "—",
                  },
                  {
                    label: "Provider connection",
                    value:
                      boundConnectionMeta !== undefined ? (
                        <Link
                          to={`/models/connections/${boundConnectionMeta.id}`}
                        >
                          {boundConnectionMeta.name}
                        </Link>
                      ) : (
                        "—"
                      ),
                  },
                  {
                    label: "Configuration version",
                    value:
                      latestVersion?.version !== undefined
                        ? `Version ${String(latestVersion.version)}`
                        : "Not saved yet",
                  },
                ]}
              />
            </ModelResourceDetailCard>

            <ModelResourceDetailCard
              icon={<Activity size={20} strokeWidth={1.85} />}
              title="Verification"
              description="Last connectivity test for the saved configuration. This is not continuous monitoring."
            >
              <ConnectivityResultPanel
                outcome={connectivityOutcome}
                testPending={testMutation.isPending}
                guidance={verificationGuidance}
                testedAtLabel={formatLastVerifiedLabel(verification)}
                testId="model-detail-connectivity"
                onOperatorAction={handleConnectivityAction}
              />
              <ModelResourceMetadataGrid
                items={[
                  {
                    label: "Last tested",
                    value:
                      lastTested !== undefined
                        ? new Date(lastTested).toLocaleString()
                        : "Not tested yet",
                  },
                  {
                    label: "Last successful test",
                    value:
                      lastSuccess !== undefined
                        ? new Date(lastSuccess).toLocaleString()
                        : "—",
                  },
                  ...(verification?.failureCode !== undefined &&
                  verification.appliesToCurrentBinding
                    ? [
                        {
                          label: "Failure code",
                          value: (
                            <span className="mono">
                              {verification.failureCode}
                            </span>
                          ),
                        },
                      ]
                    : []),
                  ...(verification?.credentialUsable === false
                    ? [
                        {
                          label: "Credential",
                          value:
                            "Unavailable — update or rotate the provider API key.",
                        },
                      ]
                    : []),
                  ...(boundConnectionArchived
                    ? [
                        {
                          label: "Connection",
                          value:
                            "Archived — existing agents may still use saved bindings.",
                        },
                      ]
                    : []),
                ]}
              />
            </ModelResourceDetailCard>

            <ModelDependencySection
              kind="model"
              id={modelProfileId}
              sectionRef={usageSectionRef}
            />

            <ModelResourceDetailCard
              icon={<History size={20} strokeWidth={1.85} />}
              title="Version history"
            >
              {versions.length === 0 ? (
                <p className="muted" role="status">
                  No configuration versions yet.
                </p>
              ) : (
                <DataTableRegion caption="Version history">
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Model</th>
                      <th scope="col">Verification</th>
                      <th scope="col">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {versions.map((version) => {
                      const isLatest = latestVersion?.id === version.id;
                      return (
                        <tr key={version.id}>
                          <td>
                            {version.version}
                            {isLatest ? (
                              <span className="models-version-latest-badge">
                                Latest
                              </span>
                            ) : null}
                          </td>
                          <td className="mono">{version.model}</td>
                          <td>
                            {version.verification === undefined
                              ? "Not tested"
                              : version.verification.appliesToCurrentBinding &&
                                  version.verification.outcome === "READY"
                                ? "Ready"
                                : version.verification.outcome === "FAILED"
                                  ? "Failed"
                                  : describeModelOperationalStatus(
                                      resolveProfileOperationalStatusFromVersions(
                                        {
                                          versions: [version],
                                        },
                                      ),
                                    )}
                          </td>
                          <td>
                            {new Date(version.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTableRegion>
              )}
            </ModelResourceDetailCard>

            <AdvancedSettingsDisclosure
              className="models-resource-advanced-details panel"
              label="Advanced details"
              description="Technical identifiers and metadata"
            >
              <dl className="meta-list">
                <div>
                  <dt>ModelProfile ID</dt>
                  <dd className="mono">{modelProfileId}</dd>
                </div>
                {profile !== undefined ? (
                  <div>
                    <dt>Identifier</dt>
                    <dd className="mono">{profile.key}</dd>
                  </div>
                ) : null}
                {latestVersion?.modelProviderConnectionVersionId !==
                undefined ? (
                  <div>
                    <dt>Connection version ID</dt>
                    <dd className="mono">
                      {latestVersion.modelProviderConnectionVersionId}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </AdvancedSettingsDisclosure>
          </>
        ) : null}

        <ModelProfileUpdateDialog
          open={updateOpen}
          profileId={modelProfileId}
          profileName={profile?.name ?? "Model"}
          latestVersion={latestVersion}
          onClose={() => setUpdateOpen(false)}
          onSaved={refresh}
          onUpdateProviderConnection={() => {
            if (connectionIdForVersion === undefined) {
              return;
            }
            setUpdateOpen(false);
            void navigate(
              `/models/connections/${encodeURIComponent(connectionIdForVersion)}?updateKey=1`,
            );
          }}
        />
      </div>
    </ModelResourceDetailPage>
  );
}
