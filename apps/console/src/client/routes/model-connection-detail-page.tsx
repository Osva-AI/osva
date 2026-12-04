import { useState } from "react";
import { useParams } from "react-router-dom";

import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { OperatorGuidancePanel } from "../components/operator/operator-guidance";
import { Button, LinkButton } from "../components/ui/button";
import { DataTableRegion } from "../components/ui/data-table-region";
import { PageHeader } from "../components/ui/page-header";
import { SectionPanel } from "../components/ui/section-panel";
import { TextField } from "../components/ui/field";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import {
  useAppendModelProviderConnectionVersionMutation,
  useModelProviderConnectionVersionsQuery,
  useModelProviderConnectionsListQuery,
  useTestModelProviderConnectionVersionMutation,
} from "../hooks/use-models";
import { ConsoleApiError } from "../lib/console-api";
import type { OperatorGuidance } from "../lib/operator-diagnostics";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
} from "../lib/operator-diagnostics";
import {
  describeConnectionConfigurationStatus,
  describeModelConnectivityStatus,
  resolveConnectionConfigurationStatus,
  type ModelConnectivityDisplayStatus,
} from "../lib/model-guided-setup";
import {
  describeModelsExecuteRoleRequirement,
  describeModelsWriteRoleRequirement,
  formatConnectionCredentialStatus,
  formatConnectionEndpointSummary,
  formatModelProviderLabel,
} from "../lib/model-resource-presentation";
import {
  roleCanExecuteControlPlaneActions,
  roleCanWriteControlPlaneResources,
} from "../lib/permissions";

export function ModelConnectionDetailPage() {
  const { connectionId } = useParams<{ connectionId: string }>();
  const authQuery = useAuthContextQuery();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const versionsQuery = useModelProviderConnectionVersionsQuery(connectionId);
  const appendMutation = useAppendModelProviderConnectionVersionMutation(
    connectionId ?? "",
  );
  const [baseUrl, setBaseUrl] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [credentialKey, setCredentialKey] = useState("");
  const [testModel, setTestModel] = useState("");
  const [connectivityGuidance, setConnectivityGuidance] = useState<
    OperatorGuidance | undefined
  >();
  const [appendMessage, setAppendMessage] = useState<string | undefined>();
  const [showUpdateForm, setShowUpdateForm] = useState(false);
  const [connectivityStatus, setConnectivityStatus] =
    useState<ModelConnectivityDisplayStatus>("not_verified");

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canExecute =
    authQuery.data !== undefined &&
    roleCanExecuteControlPlaneActions(authQuery.data.role);

  const connection = connectionsQuery.data?.connections.find(
    (item) => item.id === connectionId,
  );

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

  return (
    <div
      className="models-v2 page-stack activity-v2"
      data-testid="models-connection-detail-page"
    >
      <PageHeader
        title={connection?.name ?? "Provider connection"}
        subtitle={
          connection !== undefined
            ? `${formatModelProviderLabel(connection.provider)} · identifier ${connection.key}`
            : "Connection detail"
        }
        actions={
          <LinkButton variant="secondary" to="/models/connections">
            Back to connections
          </LinkButton>
        }
      />

      <ModelsSectionNav active="connections" />

      {!canWrite ? (
        <section className="activity-v2-degraded" role="status">
          <p className="activity-v2-degraded-title">Read-only access</p>
          <p className="muted">{describeModelsWriteRoleRequirement()}</p>
        </section>
      ) : null}

      {versionsQuery.data !== undefined && connection !== undefined ? (
        <section
          className="models-detail-summary"
          data-testid="models-connection-summary"
        >
          <div className="models-detail-summary-head">
            <ProviderLogo provider={connection.provider} size="lg" />
            <div>
              <p className="models-detail-summary-title">{connection.name}</p>
              <p className="muted">
                {formatModelProviderLabel(connection.provider)}
              </p>
            </div>
            <span
              className={`models-status-pill models-status-pill-${resolveConnectionConfigurationStatus(versionsQuery.data.versions) === "configured" ? "configured" : "incomplete"}`}
            >
              {describeConnectionConfigurationStatus(
                resolveConnectionConfigurationStatus(
                  versionsQuery.data.versions,
                ),
              )}
            </span>
          </div>
          <dl className="models-kv-summary">
            <div className="models-kv-row">
              <dt>Latest version</dt>
              <dd>
                {versionsQuery.data.versions.length > 0
                  ? `Version ${String(
                      versionsQuery.data.versions.reduce((best, item) =>
                        item.version > best.version ? item : best,
                      ).version,
                    )}`
                  : "Not saved yet"}
              </dd>
            </div>
            <div className="models-kv-row">
              <dt>API endpoint</dt>
              <dd className="mono">
                {formatConnectionEndpointSummary(
                  versionsQuery.data.versions.at(-1) ?? {},
                )}
              </dd>
            </div>
            <div className="models-kv-row">
              <dt>Credential reference</dt>
              <dd>
                {versionsQuery.data.versions.length > 0
                  ? formatConnectionCredentialStatus(
                      versionsQuery.data.versions.reduce((best, item) =>
                        item.version > best.version ? item : best,
                      ),
                    )
                  : "Not set"}
              </dd>
            </div>
            <div className="models-kv-row">
              <dt>Connectivity</dt>
              <dd>{describeModelConnectivityStatus(connectivityStatus)}</dd>
            </div>
          </dl>
          {canWrite && !showUpdateForm ? (
            <div className="models-detail-summary-actions">
              <Button
                type="button"
                variant="primary"
                onClick={() => setShowUpdateForm(true)}
              >
                Update connection
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {canWrite && showUpdateForm ? (
        <div data-testid="models-connection-update-form">
          <SectionPanel
            title="Update connection"
            description="Saving creates a new configuration version. Enter a new credential reference only when rotating secrets."
          >
            <div className="filters models-v2-filters">
              <TextField
                id="connection-endpoint"
                label="Custom API endpoint"
                hint="OpenAI-compatible base URL. Leave empty to use the provider default."
                value={baseUrl}
                onChange={(event) => {
                  setBaseUrl(event.target.value);
                  setAppendMessage(undefined);
                }}
                placeholder="https://litellm.example.com/v1"
              />
              <TextField
                id="connection-credential"
                label="Credential reference"
                optional
                value={credentialKey}
                onChange={(event) => setCredentialKey(event.target.value)}
                placeholder="OPENAI_API_KEY"
                autoComplete="off"
              />
            </div>
            <details className="models-v2-tech-details models-setup-advanced">
              <summary>Advanced settings</summary>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={allowPrivate}
                  onChange={(event) => setAllowPrivate(event.target.checked)}
                />
                Allow private/loopback networks for this endpoint
              </label>
            </details>
            {appendMessage !== undefined ? (
              <p className="models-v2-success" role="status">
                {appendMessage}
              </p>
            ) : null}
            <Button
              type="button"
              variant="primary"
              loading={appendMutation.isPending}
              onClick={() =>
                void appendMutation
                  .mutateAsync({
                    ...(baseUrl.trim().length > 0
                      ? {
                          endpoint: {
                            baseUrl: baseUrl.trim(),
                            allowPrivateNetworks: allowPrivate,
                          },
                        }
                      : {}),
                    ...(credentialKey.trim().length > 0
                      ? { credentialRef: { key: credentialKey.trim() } }
                      : {}),
                  })
                  .then((created) => {
                    setBaseUrl("");
                    setCredentialKey("");
                    setAppendMessage(
                      `Saved configuration version ${String(created.version)}.`,
                    );
                    void versionsQuery.refetch();
                  })
                  .catch(() => {
                    setAppendMessage(undefined);
                  })
              }
            >
              Save new version
            </Button>
          </SectionPanel>
        </div>
      ) : null}

      <details className="models-v2-tech-details">
        <summary>Developer details</summary>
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
      </details>

      {versionsQuery.data !== undefined ? (
        <div className="models-detail-version-history">
          <SectionPanel
            title="Version history"
            description="Model configurations bind to one of these connection configuration versions."
          >
            {canExecute ? (
              <TextField
                id="connection-test-model"
                label="Model to test"
                hint="Tests send one small inference request. Use the same model id as your model configuration."
                value={testModel}
                onChange={(event) => setTestModel(event.target.value)}
                placeholder="Model id from a ModelProfileVersion (e.g. gpt-4o)"
              />
            ) : (
              <p className="muted" role="status">
                {describeModelsExecuteRoleRequirement()}
              </p>
            )}
            {versionsQuery.data.versions.length === 0 ? (
              <p className="muted" role="status">
                No configuration versions yet. Complete connection setup above.
              </p>
            ) : (
              <DataTableRegion caption="Connection versions">
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col">Endpoint</th>
                    <th scope="col">Credential</th>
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
                      onConnectivityStatus={setConnectivityStatus}
                    />
                  ))}
                </tbody>
              </DataTableRegion>
            )}
            {connectivityGuidance !== undefined ? (
              <OperatorGuidancePanel
                guidance={connectivityGuidance}
                testId="model-connectivity-guidance"
              />
            ) : null}
          </SectionPanel>
        </div>
      ) : null}
    </div>
  );
}

function VersionRow(props: {
  readonly connectionId: string;
  readonly version: {
    readonly id: string;
    readonly version: number;
    readonly endpoint?: { readonly baseUrl: string };
    readonly credential?: { readonly configured: true };
  };
  readonly canExecute: boolean;
  readonly testModel: string;
  readonly onTestGuidance: (value: OperatorGuidance | undefined) => void;
  readonly onConnectivityStatus: (
    value: ModelConnectivityDisplayStatus,
  ) => void;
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
                  props.onConnectivityStatus(
                    result.status === "READY" ? "test_passed" : "test_failed",
                  );
                  props.onTestGuidance(
                    describeModelConnectivityResult({
                      status: result.status,
                      code: result.code,
                    }),
                  );
                })
                .catch((error: unknown) => {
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
                  props.onConnectivityStatus("test_failed");
                  props.onTestGuidance(guidance);
                });
            }}
          >
            Test
          </Button>
        ) : null}
      </td>
    </tr>
  );
}
