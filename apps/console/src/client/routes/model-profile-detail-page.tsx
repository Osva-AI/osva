import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { ConnectionVersionPicker } from "../components/models/connection-version-picker";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ErrorState } from "../components/error-state/error-state";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button, LinkButton } from "../components/ui/button";
import { DataTableRegion } from "../components/ui/data-table-region";
import { PageHeader } from "../components/ui/page-header";
import { SectionPanel } from "../components/ui/section-panel";
import { SelectField, TextField } from "../components/ui/field";
import { useAuthContextQuery } from "../hooks/use-auth-context";
import {
  useAppendModelProfileVersionMutation,
  useModelProfileVersionsQuery,
  useModelProfilesListQuery,
} from "../hooks/use-models";
import {
  describeModelConfigurationStatus,
  resolveLatestProfileVersion,
  resolveProfileConfigurationStatus,
} from "../lib/model-guided-setup";
import {
  describeModelsWriteRoleRequirement,
  formatModelProviderLabel,
} from "../lib/model-resource-presentation";
import { roleCanWriteControlPlaneResources } from "../lib/permissions";

export function ModelProfileDetailPage() {
  const { modelProfileId } = useParams<{ modelProfileId: string }>();
  const authQuery = useAuthContextQuery();
  const profilesQuery = useModelProfilesListQuery();
  const versionsQuery = useModelProfileVersionsQuery(modelProfileId);
  const appendMutation = useAppendModelProfileVersionMutation(
    modelProfileId ?? "",
  );
  const [showUpdateForm, setShowUpdateForm] = useState(false);
  const [provider, setProvider] = useState("OPENAI");
  const [model, setModel] = useState("");
  const [connectionVersionId, setConnectionVersionId] = useState("");
  const [appendMessage, setAppendMessage] = useState<string | undefined>();

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);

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
  const incomplete = configurationStatus !== "configured";
  const statusLabel = describeModelConfigurationStatus(configurationStatus);
  const pillClass = incomplete ? "incomplete" : "configured";

  return (
    <div
      className="models-v2 page-stack activity-v2"
      data-testid="models-profile-detail-page"
    >
      <PageHeader
        title={profile?.name ?? "Model profile"}
        subtitle="Review saved model configuration before publishing agents."
        actions={
          <LinkButton variant="secondary" to="/models">
            Back to Models
          </LinkButton>
        }
      />

      <ModelsSectionNav active="profiles" />

      {!canWrite ? (
        <section className="activity-v2-degraded" role="status">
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
        <section
          className="models-detail-summary"
          aria-labelledby="profile-summary-heading"
        >
          <h2 id="profile-summary-heading" className="visually-hidden">
            Model profile summary
          </h2>
          <div className="models-detail-summary-head">
            {latestVersion?.provider !== undefined ? (
              <ProviderLogo provider={latestVersion.provider} size="lg" />
            ) : null}
            <div>
              <p className="models-detail-summary-title">
                {profile?.name ?? "Model profile"}
              </p>
              {latestVersion?.model !== undefined ? (
                <p className="mono muted">{latestVersion.model}</p>
              ) : (
                <p className="muted">No model identifier saved yet.</p>
              )}
            </div>
            <span
              className={`models-status-pill models-status-pill-${pillClass}`}
              data-status={configurationStatus}
            >
              {statusLabel}
            </span>
          </div>
          <dl className="models-kv-summary">
            <div className="models-kv-row">
              <dt>Provider</dt>
              <dd>
                {latestVersion?.provider !== undefined
                  ? formatModelProviderLabel(latestVersion.provider)
                  : "—"}
              </dd>
            </div>
            <div className="models-kv-row">
              <dt>Configuration version</dt>
              <dd>
                {latestVersion?.version !== undefined
                  ? `Version ${String(latestVersion.version)}`
                  : "Not saved yet"}
              </dd>
            </div>
            <div className="models-kv-row">
              <dt>Connectivity</dt>
              <dd>Not verified</dd>
            </div>
          </dl>
          {canWrite && !showUpdateForm ? (
            incomplete ? (
              <Link className="button button-primary" to="/models">
                Complete setup
              </Link>
            ) : (
              <Button
                type="button"
                variant="primary"
                onClick={() => setShowUpdateForm(true)}
              >
                Update model configuration
              </Button>
            )
          ) : null}
        </section>
      ) : null}

      {canWrite && showUpdateForm ? (
        <div data-testid="models-profile-update-form">
          <SectionPanel
            title="Update model configuration"
            description="Saving creates a new immutable version."
          >
            <div className="filters models-v2-filters models-detail-update-fields">
              <SelectField
                id="model-profile-provider"
                label="Provider"
                value={provider}
                onChange={(event) => setProvider(event.target.value)}
              >
                <option value="OPENAI">OpenAI</option>
                <option value="ANTHROPIC">Anthropic</option>
                <option value="GOOGLE_GEMINI">Google Gemini</option>
              </SelectField>
              <TextField
                id="model-profile-model"
                label="Model identifier"
                hint="Provider model id (for example gpt-4o)."
                required
                value={model}
                onChange={(event) => {
                  setModel(event.target.value);
                  setAppendMessage(undefined);
                }}
                placeholder="gpt-4o"
              />
              <ConnectionVersionPicker
                value={connectionVersionId}
                onChange={(next) => {
                  setConnectionVersionId(next);
                  setAppendMessage(undefined);
                }}
              />
            </div>
            {appendMessage !== undefined ? (
              <p className="models-v2-success" role="status">
                {appendMessage}
              </p>
            ) : null}
            <Button
              type="button"
              variant="primary"
              loading={appendMutation.isPending}
              disabled={model.trim().length === 0}
              onClick={() =>
                void appendMutation
                  .mutateAsync({
                    provider,
                    model: model.trim(),
                    ...(connectionVersionId.trim().length > 0
                      ? {
                          modelProviderConnectionVersionId:
                            connectionVersionId.trim(),
                        }
                      : {}),
                  })
                  .then((created) => {
                    setModel("");
                    setConnectionVersionId("");
                    setAppendMessage(
                      `Saved configuration version ${String(created.version)}.`,
                    );
                    void versionsQuery.refetch();
                  })
                  .catch(() => setAppendMessage(undefined))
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
            <dt>ModelProfile ID</dt>
            <dd className="mono">{modelProfileId}</dd>
          </div>
          {profile !== undefined ? (
            <div>
              <dt>Identifier</dt>
              <dd className="mono">{profile.key}</dd>
            </div>
          ) : null}
        </dl>
      </details>

      {versionsQuery.data !== undefined ? (
        <div className="models-detail-version-history">
          <SectionPanel title="Version history">
            {versions.length === 0 ? (
              <p className="muted" role="status">
                No configuration versions yet.
              </p>
            ) : (
              <DataTableRegion caption="Model profile versions">
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col">Provider</th>
                    <th scope="col">Model</th>
                    <th scope="col">Connection version</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((version) => (
                    <tr key={version.id}>
                      <td>{version.version}</td>
                      <td>{formatModelProviderLabel(version.provider)}</td>
                      <td className="mono">{version.model}</td>
                      <td className="mono">
                        {version.modelProviderConnectionVersionId ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTableRegion>
            )}
          </SectionPanel>
        </div>
      ) : null}
    </div>
  );
}
