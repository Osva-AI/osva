import { Activity, History, Network, Plus, Settings2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AdvancedSettingsDisclosure } from "../components/models/advanced-settings-disclosure";
import {
  ModelDependencySection,
  ModelLifecycleMenu,
} from "../components/models/model-lifecycle-controls";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { ModelConnectionUpdateDialog } from "../components/models/model-connection-update-dialog";
import {
  ModelResourceBreadcrumb,
  ModelResourceDetailCard,
  ModelResourceDetailPage,
  ModelResourceHeader,
  ModelResourceMetadataGrid,
} from "../components/models/model-resource-detail-layout";
import { ConnectivityResultPanel } from "../components/models/connectivity-result-panel";
import { useModelDetailSectionFocus } from "../hooks/use-model-detail-section-focus";
import { Button } from "../components/ui/button";
import { DataTableRegion } from "../components/ui/data-table-region";
import { TextField } from "../components/ui/field";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import {
  useModelProviderConnectionVersionsQuery,
  useModelConnectionDependenciesQuery,
  useModelProviderConnectionsListQuery,
  useTestModelProviderConnectionVersionMutation,
} from "../hooks/use-models";
import { ConsoleApiError, workspaceMutationFetch } from "../lib/console-api";
import { useWorkspaceQueryScope } from "../hooks/use-workspace-query-scope";
import type {
  ModelProviderOperatorActionId,
  OperatorGuidance,
} from "../lib/operator-diagnostics";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
} from "../lib/operator-diagnostics";
import {
  describeConnectionConfigurationStatus,
  describeConnectionVerificationKind,
  describeModelConnectivityStatus,
  resolveConnectionConfigurationStatus,
  resolveConnectionVerificationDisplayStatus,
} from "../lib/model-guided-setup";
import type { ModelProviderConnectionVersionResource } from "../hooks/use-models";
import {
  describeModelsExecuteRoleRequirement,
  describeModelsWriteRoleRequirement,
  formatConnectionCredentialStatus,
  formatConnectionEndpointSummary,
  formatModelProviderLabel,
} from "../lib/model-resource-presentation";
import {
  roleCanAdminControlPlaneResources,
  roleCanExecuteControlPlaneActions,
  roleCanWriteControlPlaneResources,
} from "../lib/permissions";

export function ModelConnectionDetailPage() {
  const { connectionId } = useParams<{ connectionId: string }>();
  const authQuery = useAuthContextQuery();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const versionsQuery = useModelProviderConnectionVersionsQuery(connectionId);
  const workspaceId = useWorkspaceQueryScope();
  const [testModel, setTestModel] = useState("");
  const [connectivityGuidance, setConnectivityGuidance] = useState<
    OperatorGuidance | undefined
  >();
  const [, setAppendMessage] = useState<string | undefined>();
  const [showUpdateForm, setShowUpdateForm] = useState(false);
  const [focusApiKeyOnOpen, setFocusApiKeyOnOpen] = useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    usageSectionRef,
    managementSectionRef,
    focusUsageSection,
    focusManagementSection,
  } = useModelDetailSectionFocus();

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canExecute =
    authQuery.data !== undefined &&
    roleCanExecuteControlPlaneActions(authQuery.data.role);
  const canAdmin =
    authQuery.data !== undefined &&
    roleCanAdminControlPlaneResources(authQuery.data.role);
  const dependenciesQuery = useModelConnectionDependenciesQuery(connectionId);

  useEffect(() => {
    if (searchParams.get("updateKey") !== "1" || !canWrite) {
      return;
    }
    setFocusApiKeyOnOpen(true);
    setShowUpdateForm(true);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("updateKey");
        return next;
      },
      { replace: true },
    );
  }, [canWrite, searchParams, setSearchParams]);

  const connection = connectionsQuery.data?.connections.find(
    (item) => item.id === connectionId,
  );
  const versions = versionsQuery.data?.versions ?? [];
  const latestVersion = versions.reduce<
    ModelProviderConnectionVersionResource | undefined
  >(
    (best, version) =>
      best === undefined || version.version > best.version ? version : best,
    undefined,
  );
  const latestVerification = latestVersion?.verification;
  const connectivityDisplay =
    resolveConnectionVerificationDisplayStatus(latestVerification);

  if (connectionId === undefined) {
    return (
      <ErrorState
        title="Invalid route"
        error={new Error("Missing connectionId.")}
      />
    );
  }

  if (connectionsQuery.isLoading || versionsQuery.isLoading) {
    return <LoadingBlock label="Loading connection…" />;
  }

  if (connectionsQuery.isError) {
    return (
      <ErrorState
        title="Failed to load connection"
        error={connectionsQuery.error}
      />
    );
  }

  if (versionsQuery.isError) {
    return (
      <ErrorState
        title="Failed to load connection versions"
        error={versionsQuery.error}
      />
    );
  }

  const configStatus = resolveConnectionConfigurationStatus(
    versionsQuery.data?.versions ?? [],
  );
  const configuredLabel = describeConnectionConfigurationStatus(configStatus);
  const connectivityOutcome =
    connectivityDisplay === "test_passed"
      ? "passed"
      : connectivityDisplay === "test_failed"
        ? "failed"
        : "not_tested";

  function openAddModel(): void {
    if (connection === undefined) {
      return;
    }
    void navigate(`/models?connection=${encodeURIComponent(connection.id)}`);
  }

  function openUpdateConnection(focusKey: boolean): void {
    setFocusApiKeyOnOpen(focusKey);
    setShowUpdateForm(true);
  }

  const runInferenceTestRef = useRef<(() => void) | null>(null);

  function handleConnectivityAction(
    action: ModelProviderOperatorActionId,
  ): void {
    if (action === "update_api_key") {
      openUpdateConnection(true);
      return;
    }
    if (action === "change_model") {
      document.getElementById("connection-test-model-summary")?.focus();
      return;
    }
    if (action === "retry") {
      runInferenceTestRef.current?.();
    }
  }

  return (
    <ModelResourceDetailPage>
      <div
        className="models-v2 activity-v2"
        data-testid="models-connection-detail-page"
      >
        <ModelsSectionNav active="connections" />

        {!canWrite ? (
          <section className="activity-v2-degraded" role="status">
            <p className="activity-v2-degraded-title">Read-only access</p>
            <p className="muted">{describeModelsWriteRoleRequirement()}</p>
          </section>
        ) : null}

        {versionsQuery.data !== undefined && connection !== undefined ? (
          <>
            <ModelResourceHeader
              breadcrumb={
                <ModelResourceBreadcrumb
                  parentLabel="AI providers"
                  parentTo="/models/connections"
                  currentLabel={connection.name}
                />
              }
              logo={<ProviderLogo provider={connection.provider} size="lg" />}
              title={connection.name}
              statusBadge={
                <span
                  className={`models-status-pill models-status-pill-${configStatus === "configured" ? "configured" : "incomplete"}`}
                >
                  {configuredLabel}
                </span>
              }
              subtitle={`${formatModelProviderLabel(connection.provider)} · ${connection.key}`}
              primaryAction={
                canWrite ? (
                  <Button
                    type="button"
                    variant="primary"
                    onClick={openAddModel}
                  >
                    <Plus size={16} strokeWidth={1.85} aria-hidden="true" />
                    Add model
                  </Button>
                ) : null
              }
              secondaryAction={
                canWrite ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => openUpdateConnection(false)}
                  >
                    <Settings2
                      size={16}
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    Update connection
                  </Button>
                ) : null
              }
              menu={
                <ModelLifecycleMenu
                  kind="connection"
                  id={connection.id}
                  name={connection.name}
                  lifecycleStatus={connection.status}
                  canWrite={canWrite}
                  canAdmin={canAdmin}
                  deletable={dependenciesQuery.data?.deletable === true}
                  manageTo={`/models/connections/${connection.id}`}
                  includeManageLink={false}
                  detailMenu
                  onAddModel={openAddModel}
                  onManageConnection={focusManagementSection}
                  onUpdateApiKey={() => openUpdateConnection(true)}
                  onViewDependencies={focusUsageSection}
                />
              }
            />
            <ModelResourceDetailCard
              icon={<Network size={20} strokeWidth={1.85} />}
              title="Configuration overview"
            >
              <ModelResourceMetadataGrid
                items={[
                  {
                    label: "Provider",
                    value: formatModelProviderLabel(connection.provider),
                  },
                  {
                    label: "Latest configuration version",
                    value:
                      versionsQuery.data.versions.length > 0
                        ? `Version ${String(latestVersion?.version ?? "—")}`
                        : "Not saved yet",
                  },
                  {
                    label: "API endpoint",
                    value: (
                      <span className="mono">
                        {formatConnectionEndpointSummary(latestVersion ?? {})}
                      </span>
                    ),
                  },
                  {
                    label: "Authentication method",
                    value:
                      latestVersion !== undefined
                        ? formatConnectionCredentialStatus(latestVersion)
                        : "Not set",
                  },
                  {
                    label: "Credential status",
                    value:
                      latestVersion?.credential?.source === "managed"
                        ? "Managed API key"
                        : "External reference",
                  },
                  {
                    label: "Inference verification",
                    value: describeModelConnectivityStatus(connectivityDisplay),
                  },
                ]}
              />
            </ModelResourceDetailCard>
          </>
        ) : null}

        {latestVersion !== undefined && connection !== undefined ? (
          <ModelResourceDetailCard
            icon={<Activity size={20} strokeWidth={1.85} />}
            title="Verification"
            description="Inference tests send one small request using the model id below."
          >
            <div data-testid="models-connection-verification">
              {canExecute ? (
                <div className="filters models-v2-filters">
                  <TextField
                    id="connection-test-model-summary"
                    label="Model to test"
                    hint="Use the same model id as your model configuration."
                    value={testModel}
                    onChange={(event) => setTestModel(event.target.value)}
                    placeholder="e.g. gpt-4o"
                  />
                  <ConnectionInferenceTestButton
                    connectionId={connectionId}
                    version={latestVersion}
                    testModel={testModel}
                    canExecute={canExecute}
                    onGuidance={setConnectivityGuidance}
                    onAfterTest={() => void versionsQuery.refetch()}
                    onBindRunTest={(run) => {
                      runInferenceTestRef.current = run;
                    }}
                  />
                </div>
              ) : (
                <p className="muted" role="status">
                  {describeModelsExecuteRoleRequirement()}
                </p>
              )}
              {latestVerification !== undefined ? (
                <dl className="models-kv-summary">
                  <div className="models-kv-row">
                    <dt>Result</dt>
                    <dd>
                      {describeModelConnectivityStatus(connectivityDisplay)}
                    </dd>
                  </div>
                  <div className="models-kv-row">
                    <dt>Checked</dt>
                    <dd>
                      {new Date(latestVerification.checkedAt).toLocaleString()}
                    </dd>
                  </div>
                  {latestVerification.lastSuccessAt !== undefined ? (
                    <div className="models-kv-row">
                      <dt>Last success</dt>
                      <dd>
                        {new Date(
                          latestVerification.lastSuccessAt,
                        ).toLocaleString()}
                      </dd>
                    </div>
                  ) : null}
                  {latestVerification.failureCode !== undefined ? (
                    <div className="models-kv-row">
                      <dt>Failure code</dt>
                      <dd className="mono">{latestVerification.failureCode}</dd>
                    </div>
                  ) : null}
                  {latestVerification.kind !== undefined ? (
                    <div className="models-kv-row">
                      <dt>Verification type</dt>
                      <dd>
                        {describeConnectionVerificationKind(
                          latestVerification.kind,
                        )}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : (
                <p className="muted" role="status">
                  No verification recorded for the latest configuration yet.
                </p>
              )}
              <ConnectivityResultPanel
                outcome={connectivityOutcome}
                testPending={false}
                guidance={connectivityGuidance}
                onOperatorAction={handleConnectivityAction}
              />
            </div>
          </ModelResourceDetailCard>
        ) : null}

        {connectionId !== undefined ? (
          <ModelDependencySection
            kind="connection"
            id={connectionId}
            sectionRef={usageSectionRef}
          />
        ) : null}

        {connection !== undefined ? (
          <ModelConnectionUpdateDialog
            open={canWrite && showUpdateForm}
            connectionId={connection.id}
            connectionName={connection.name}
            provider={connection.provider}
            latestVersion={latestVersion}
            focusApiKey={focusApiKeyOnOpen}
            onClose={() => {
              setShowUpdateForm(false);
              setFocusApiKeyOnOpen(false);
            }}
            onSaved={() => void versionsQuery.refetch()}
          />
        ) : null}

        <AdvancedSettingsDisclosure label="Advanced details">
          <dl className="meta-list">
            <div>
              <dt>Connection ID</dt>
              <dd className="mono">{connectionId}</dd>
            </div>
            {connection !== undefined ? (
              <div>
                <dt>Identifier</dt>
                <dd className="mono">{connection.key}</dd>
              </div>
            ) : null}
          </dl>
          <p className="muted">
            Updating an API key creates a new credential version and a new
            connection configuration. Revoking one credential version stops that
            version only. Disabling the credential stops every version. Existing
            configurations may stop working, and older versions do not guarantee
            uninterrupted execution.
          </p>
          {canAdmin ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const versions = versionsQuery.data?.versions ?? [];
                const latest = versions.reduce<
                  (typeof versions)[number] | undefined
                >(
                  (best, version) =>
                    best === undefined || version.version > best.version
                      ? version
                      : best,
                  undefined,
                );
                const credentialId = latest?.credential?.credentialId;
                const credentialVersionId =
                  latest?.credential?.credentialVersionId;
                if (
                  credentialId === undefined ||
                  credentialVersionId === undefined
                ) {
                  setAppendMessage(
                    "The latest configuration does not use a revocable API key version.",
                  );
                  return;
                }
                const confirmed = window.confirm(
                  "Revoke this credential version? Configurations that use it may stop working. This does not rotate the key or disable the other versions.",
                );
                if (!confirmed) {
                  return;
                }
                void workspaceMutationFetch(
                  `/api/v1/managed-credentials/${encodeURIComponent(credentialId)}/versions/${encodeURIComponent(credentialVersionId)}/revoke`,
                  {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: "{}",
                  },
                  { workspaceId },
                )
                  .then(() => {
                    setAppendMessage(
                      "This credential version was revoked. Configurations that use it may stop working.",
                    );
                    void versionsQuery.refetch();
                  })
                  .catch(() => {
                    setAppendMessage(
                      "OSVA could not revoke this credential version.",
                    );
                  });
              }}
            >
              Revoke latest credential version
            </Button>
          ) : null}
        </AdvancedSettingsDisclosure>

        {versionsQuery.data !== undefined ? (
          <ModelResourceDetailCard
            ref={managementSectionRef}
            icon={<History size={20} strokeWidth={1.85} />}
            title="Version history"
            id="manage"
            tabIndex={-1}
          >
            <div className="models-detail-version-history">
              {versionsQuery.data.versions.length === 0 ? (
                <p className="muted" role="status">
                  No configuration versions yet. Complete connection setup
                  above.
                </p>
              ) : (
                <DataTableRegion caption="Connection versions">
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Endpoint</th>
                      <th scope="col">Credential</th>
                      <th scope="col">Verification</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {versionsQuery.data.versions.map((version) => (
                      <VersionRow
                        key={version.id}
                        connectionId={connectionId}
                        version={version}
                        canExecute={canExecute}
                        testModel={testModel}
                        onTestGuidance={setConnectivityGuidance}
                        onAfterTest={() => void versionsQuery.refetch()}
                      />
                    ))}
                  </tbody>
                </DataTableRegion>
              )}
            </div>
          </ModelResourceDetailCard>
        ) : null}
      </div>
    </ModelResourceDetailPage>
  );
}

function ConnectionInferenceTestButton(props: {
  readonly connectionId: string;
  readonly version: ModelProviderConnectionVersionResource;
  readonly testModel: string;
  readonly canExecute: boolean;
  readonly onGuidance: (value: OperatorGuidance | undefined) => void;
  readonly onAfterTest: () => void;
  readonly onBindRunTest?: (run: (() => void) | null) => void;
}) {
  const testMutation = useTestModelProviderConnectionVersionMutation(
    props.connectionId,
    props.version.id,
  );

  const runTest = useCallback(() => {
    if (props.testModel.trim().length === 0) {
      return;
    }
    props.onGuidance(undefined);
    void testMutation
      .mutateAsync({ model: props.testModel.trim() })
      .then((result) => {
        props.onAfterTest();
        props.onGuidance(
          describeModelConnectivityResult({
            status: result.status,
            code: result.code,
          }),
        );
      })
      .catch((error: unknown) => {
        props.onAfterTest();
        const guidance =
          describeConsoleApiError(error, "model_connectivity") ??
          (error instanceof ConsoleApiError
            ? {
                title: "Connectivity test failed",
                explanation: error.message,
                nextSteps: [
                  "Verify connection endpoint and credential references.",
                ],
                severity: "error" as const,
                recoverable: true,
              }
            : {
                title: "Connectivity test failed",
                explanation:
                  error instanceof Error ? error.message : "Unexpected error.",
                nextSteps: ["Retry the connectivity test."],
                severity: "error" as const,
                recoverable: true,
              });
        props.onGuidance(guidance);
      });
  }, [props.onAfterTest, props.onGuidance, props.testModel, testMutation]);

  useEffect(() => {
    props.onBindRunTest?.(runTest);
    return () => props.onBindRunTest?.(null);
  }, [props.onBindRunTest, runTest]);

  if (!props.canExecute) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="primary"
      loading={testMutation.isPending}
      disabled={props.testModel.trim().length === 0}
      onClick={runTest}
    >
      Test inference
    </Button>
  );
}

function VersionRow(props: {
  readonly connectionId: string;
  readonly version: ModelProviderConnectionVersionResource;
  readonly canExecute: boolean;
  readonly testModel: string;
  readonly onTestGuidance: (value: OperatorGuidance | undefined) => void;
  readonly onAfterTest: () => void;
}) {
  const testMutation = useTestModelProviderConnectionVersionMutation(
    props.connectionId,
    props.version.id,
  );

  return (
    <tr>
      <td>
        <span>{props.version.version}</span>
        <details className="models-v2-tech-details">
          <summary className="mono">Version ID</summary>
          <span className="mono">{props.version.id}</span>
        </details>
      </td>
      <td className="mono">{formatConnectionEndpointSummary(props.version)}</td>
      <td>{formatConnectionCredentialStatus(props.version)}</td>
      <td>
        {props.version.verification === undefined
          ? "Not verified"
          : describeModelConnectivityStatus(
              resolveConnectionVerificationDisplayStatus(
                props.version.verification,
              ),
            )}
      </td>
      <td>
        {props.canExecute ? (
          <Button
            type="button"
            variant="secondary"
            loading={testMutation.isPending}
            disabled={props.testModel.trim().length === 0}
            onClick={() => {
              props.onTestGuidance(undefined);
              void testMutation
                .mutateAsync({ model: props.testModel.trim() })
                .then((result) => {
                  props.onAfterTest();
                  props.onTestGuidance(
                    describeModelConnectivityResult({
                      status: result.status,
                      code: result.code,
                    }),
                  );
                })
                .catch((error: unknown) => {
                  props.onAfterTest();
                  const guidance =
                    describeConsoleApiError(error, "model_connectivity") ??
                    (error instanceof ConsoleApiError
                      ? {
                          title: "Connectivity test failed",
                          explanation: error.message,
                          nextSteps: [
                            "Verify connection version endpoint and credential references.",
                          ],
                          severity: "error" as const,
                          recoverable: true,
                        }
                      : {
                          title: "Connectivity test failed",
                          explanation:
                            error instanceof Error
                              ? error.message
                              : "Unexpected error.",
                          nextSteps: ["Retry the connectivity test."],
                          severity: "error" as const,
                          recoverable: true,
                        });
                  props.onTestGuidance(guidance);
                });
            }}
          >
            Retest
          </Button>
        ) : null}
      </td>
    </tr>
  );
}
