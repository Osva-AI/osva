import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ModelSetupDialog } from "../components/models/model-setup-dialog";
import type { ModelSetupResumeState } from "../components/models/model-setup-dialog";
import { ModelsListToolbar } from "../components/models/models-list-toolbar";
import { ModelsProfileList } from "../components/models/models-profile-list";
import { ModelsSectionNav } from "../components/models/models-section-nav";
import { ProviderLogo } from "../components/models/provider-logo";
import { ModelsIconModels } from "../components/models/models-ui-icons";
import { EmptyState } from "../components/empty-state/empty-state";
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
  useModelBindingReadinessQuery,
  useModelProfilesListQuery,
  useModelProviderConnectionsListQuery,
} from "../hooks/use-models";
import {
  buildProfileSetupResumeState,
  buildSetupResumeState,
  deriveModelsWorkspacePrimaryAction,
  describeIncompleteProfilePrompt,
  describePartialWorkspaceMessage,
  MODEL_PROVIDER_OPTIONS,
  resolveLatestProfileVersion,
  resolveProfileConfigurationStatus,
} from "../lib/model-guided-setup";
import { describeModelsWriteRoleRequirement } from "../lib/model-resource-presentation";
import { roleCanWriteControlPlaneResources } from "../lib/permissions";
import { useWorkspaceQueryScope } from "../hooks/use-workspace-query-scope";

export function ModelsPage() {
  const workspaceId = useWorkspaceQueryScope();
  const [searchParams, setSearchParams] = useSearchParams();
  const authQuery = useAuthContextQuery();
  const profilesQuery = useModelProfilesListQuery();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const versionsOverviewQuery = useModelConnectionsVersionsOverviewQuery();
  const readinessQuery = useModelBindingReadinessQuery();
  const [setupOpen, setSetupOpen] = useState(
    () =>
      searchParams.get("setup") === "1" ||
      searchParams.get("setup") === "model",
  );
  const [setupResume, setSetupResume] = useState<
    ModelSetupResumeState | undefined
  >();
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("");

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);

  const workspaceReady = workspaceId !== undefined;
  const queriesLoading =
    workspaceReady &&
    (profilesQuery.isPending ||
      connectionsQuery.isPending ||
      readinessQuery.isPending);

  const queriesErrored =
    profilesQuery.isError || connectionsQuery.isError || readinessQuery.isError;

  const connectionVersionsMap = useMemo(
    () => connectionVersionsMapFromOverview(versionsOverviewQuery.data),
    [versionsOverviewQuery.data],
  );

  const profiles = profilesQuery.data?.modelProfiles ?? [];
  const connections = connectionsQuery.data?.connections ?? [];
  const profileVersions = readinessQuery.data?.profileVersions ?? [];

  const isEmptyWorkspace =
    !queriesLoading &&
    !queriesErrored &&
    connections.length === 0 &&
    profiles.length === 0;

  const primaryAction = useMemo(
    () =>
      deriveModelsWorkspacePrimaryAction({
        connections,
        connectionVersionsById: connectionVersionsMap,
        profiles,
        profileVersions,
      }),
    [connectionVersionsMap, connections, profileVersions, profiles],
  );

  const filteredProfiles = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return profiles.filter((profile) => {
      const latest = resolveLatestProfileVersion(
        profileVersions.find((p) => p.profileId === profile.id)?.versions ?? [],
      );
      const provider = latest?.provider ?? "";
      if (providerFilter.length > 0 && provider !== providerFilter) {
        return false;
      }
      if (needle.length === 0) {
        return true;
      }
      return (
        profile.name.toLowerCase().includes(needle) ||
        profile.key.toLowerCase().includes(needle) ||
        (latest?.model.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [profileVersions, profiles, providerFilter, search]);

  const profileListItems = useMemo(
    () =>
      filteredProfiles.map((profile) => {
        const versions =
          profileVersions.find((p) => p.profileId === profile.id)?.versions ??
          [];
        const latest = resolveLatestProfileVersion(versions);
        const status = resolveProfileConfigurationStatus(versions);
        return {
          profileId: profile.id,
          name: profile.name,
          provider: latest?.provider,
          model: latest?.model,
          status,
          versionNumber: latest?.version,
          versionCount: versions.length,
        };
      }),
    [filteredProfiles, profileVersions],
  );

  function openSetup(resume?: ModelSetupResumeState): void {
    setSetupResume(resume);
    setSetupOpen(true);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("setup", "1");
        return next;
      },
      { replace: true },
    );
  }

  function closeSetup(): void {
    setSetupOpen(false);
    setSetupResume(undefined);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("setup");
        return next;
      },
      { replace: true },
    );
  }

  function refreshAll(): void {
    void profilesQuery.refetch();
    void connectionsQuery.refetch();
    void readinessQuery.refetch();
    void versionsOverviewQuery.refetch();
  }

  function handlePrimaryAction(): void {
    openSetup(buildSetupResumeState(primaryAction));
  }

  if (!workspaceReady) {
    return <LoadingBlock label="Select a workspace to manage models." />;
  }

  return (
    <div
      className="models-v2 page-stack activity-v2"
      data-testid="models-v2-page"
    >
      <PageHeader
        title="Models"
        subtitle="Manage the AI models that power your agents."
        actions={
          <>
            {canWrite && !isEmptyWorkspace ? (
              <Button
                type="button"
                variant="primary"
                className="models-soft-primary"
                onClick={() => openSetup()}
              >
                Add model
              </Button>
            ) : null}
          </>
        }
      />

      <ModelsSectionNav active="profiles" />

      {!canWrite ? (
        <section className="activity-v2-degraded" role="status">
          <p className="activity-v2-degraded-title">Read-only access</p>
          <p className="muted">{describeModelsWriteRoleRequirement()}</p>
        </section>
      ) : null}

      {queriesLoading ? <LoadingBlock label="Loading models…" /> : null}

      {profilesQuery.isError ? (
        <ErrorState title="Failed to load models" error={profilesQuery.error} />
      ) : null}
      {connectionsQuery.isError ? (
        <ErrorState
          title="Failed to load provider connections"
          error={connectionsQuery.error}
        />
      ) : null}
      {readinessQuery.isError ? (
        <ErrorState
          title="Failed to load model readiness"
          error={readinessQuery.error}
        />
      ) : null}

      {!queriesLoading && !queriesErrored && isEmptyWorkspace ? (
        <section
          className="models-onboarding panel"
          data-testid="models-empty-onboarding"
        >
          <div className="models-onboarding-icon-wrap" aria-hidden="true">
            <ModelsIconModels className="models-onboarding-icon" />
          </div>
          <h2 className="models-onboarding-title">
            Set up your first AI model
          </h2>
          <p className="muted models-onboarding-lead">
            Connect an AI provider and choose a model to start building agents.
          </p>
          <div className="models-onboarding-logos" aria-hidden="true">
            {MODEL_PROVIDER_OPTIONS.map((option) => (
              <ProviderLogo key={option.id} provider={option.id} size="md" />
            ))}
          </div>
          <ol className="models-onboarding-steps" aria-label="Setup steps">
            <li>
              <span className="models-onboarding-step-index">1</span>
              Connect provider
            </li>
            <li>
              <span className="models-onboarding-step-index">2</span>
              Choose model
            </li>
            <li>
              <span className="models-onboarding-step-index">3</span>
              Test (optional)
            </li>
          </ol>
          {canWrite ? (
            <Button
              type="button"
              variant="primary"
              className="models-onboarding-primary models-soft-primary"
              onClick={() => openSetup()}
              data-testid="models-setup-primary-action"
            >
              Set up a model
            </Button>
          ) : (
            <p className="muted">{describeModelsWriteRoleRequirement()}</p>
          )}
          <p className="models-onboarding-help muted">
            <Link to="/models/connections">Provider connections</Link> explain
            credentials and endpoints.
          </p>
        </section>
      ) : null}

      {!queriesLoading &&
      !queriesErrored &&
      !isEmptyWorkspace &&
      canWrite &&
      primaryAction.kind !== "add_model" ? (
        <section className="models-partial-cta" role="status">
          <p className="muted">
            {primaryAction.kind === "complete_profile"
              ? describeIncompleteProfilePrompt(
                  profiles.find((p) => p.id === primaryAction.profileId)
                    ?.name ?? "this profile",
                )
              : describePartialWorkspaceMessage(primaryAction)}
          </p>
          <Button type="button" variant="primary" onClick={handlePrimaryAction}>
            {primaryAction.label}
          </Button>
        </section>
      ) : null}

      {!queriesLoading &&
      !queriesErrored &&
      profiles.length === 0 &&
      connections.length > 0 ? (
        <EmptyState
          title="No models configured yet"
          description="Add a model that uses one of your provider connections."
          action={
            canWrite ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => openSetup()}
              >
                Add a model
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {!queriesLoading && !queriesErrored && profiles.length > 0 ? (
        <section className="models-resource-section panel">
          <ModelsListToolbar
            search={search}
            onSearchChange={setSearch}
            providerFilter={providerFilter}
            onProviderFilterChange={setProviderFilter}
            onRefresh={refreshAll}
            refreshing={
              profilesQuery.isFetching ||
              connectionsQuery.isFetching ||
              readinessQuery.isFetching
            }
          />
          {filteredProfiles.length === 0 ? (
            <p className="muted" role="status">
              No models match your filters.
            </p>
          ) : (
            <ModelsProfileList
              items={profileListItems}
              onCompleteSetup={(profileId) => {
                const item = profileListItems.find(
                  (entry) => entry.profileId === profileId,
                );
                openSetup(
                  buildProfileSetupResumeState(
                    profileId,
                    item?.status ?? "incomplete",
                  ),
                );
              }}
            />
          )}
          <p className="muted models-v2-hint">
            <Link to="/models/connections">Provider connections</Link> manage
            credentials and endpoints separately from models.
          </p>
        </section>
      ) : null}

      <ModelSetupDialog
        open={setupOpen}
        resume={setupResume}
        onClose={closeSetup}
        onSaved={() => {
          refreshAll();
        }}
      />
    </div>
  );
}
