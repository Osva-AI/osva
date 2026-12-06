import { useEffect, useMemo, useState } from "react";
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
  useModelResourceUsageQuery,
} from "../hooks/use-models";
import {
  buildProfileSetupResumeState,
  MODEL_PROVIDER_OPTIONS,
  resolveLatestProfileVersion,
  resolveProfileConfigurationStatus,
} from "../lib/model-guided-setup";
import {
  formatLastVerifiedLabel,
  resolveProfileOperationalStatusFromVersions,
} from "../lib/model-operational-status";
import { describeModelsWriteRoleRequirement } from "../lib/model-resource-presentation";
import { describeModelUsage } from "../components/models/model-lifecycle-controls";
import {
  roleCanAdminControlPlaneResources,
  roleCanWriteControlPlaneResources,
} from "../lib/permissions";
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
  const [lifecycleFilter, setLifecycleFilter] = useState<
    "ACTIVE" | "ARCHIVED" | "ALL"
  >("ACTIVE");
  const usageQuery = useModelResourceUsageQuery();

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canAdmin =
    authQuery.data !== undefined &&
    roleCanAdminControlPlaneResources(authQuery.data.role);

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

  const filteredProfiles = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return profiles.filter((profile) => {
      const lifecycleStatus = profile.status ?? "ACTIVE";
      if (lifecycleFilter !== "ALL" && lifecycleStatus !== lifecycleFilter) {
        return false;
      }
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
  }, [lifecycleFilter, profileVersions, profiles, providerFilter, search]);

  const profileListItems = useMemo(
    () =>
      filteredProfiles.map((profile) => {
        const versions =
          profileVersions.find((p) => p.profileId === profile.id)?.versions ??
          [];
        const latest = resolveLatestProfileVersion(versions);
        const status = resolveProfileOperationalStatusFromVersions({
          versions,
          lifecycleStatus: profile.status ?? "ACTIVE",
        });
        const usage = usageQuery.data?.modelProfiles.find(
          (entry) => entry.id === profile.id,
        );
        const usageKnown =
          usageQuery.data?.complete === true && usage !== undefined;
        return {
          profileId: profile.id,
          name: profile.name,
          provider: latest?.provider,
          model: latest?.model,
          status,
          lastVerifiedLabel: formatLastVerifiedLabel(latest?.verification),
          versionNumber: latest?.version,
          versionCount: versions.length,
          lifecycleStatus: profile.status ?? "ACTIVE",
          usageLabel: describeModelUsage(
            usage,
            usageQuery.data?.complete === true,
            "agents",
          ),
          deletable:
            usageKnown &&
            usage.currentCount === 0 &&
            usage.historicalCount === 0,
        };
      }),
    [filteredProfiles, profileVersions, usageQuery.data],
  );

  const connectionParam = searchParams.get("connection");
  const profileParam = searchParams.get("profile");
  useEffect(() => {
    if (profileParam === null || profileParam.length === 0) {
      return;
    }
    setSetupResume(buildProfileSetupResumeState(profileParam, "incomplete"));
    setSetupOpen(true);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("profile");
        if (next.get("setup") === null) {
          next.set("setup", "1");
        }
        return next;
      },
      { replace: true },
    );
  }, [profileParam, setSearchParams]);

  useEffect(() => {
    if (connectionParam === null || connectionParam.length === 0) {
      return;
    }
    const versions = connectionVersionsMap.get(connectionParam) ?? [];
    if (versions.length === 0 && versionsOverviewQuery.isPending) {
      return;
    }
    const latest = versions.reduce<(typeof versions)[number] | undefined>(
      (best, version) =>
        best === undefined || version.version > best.version ? version : best,
      undefined,
    );
    setSetupResume({
      connectionId: connectionParam,
      connectionVersionId: latest?.id,
      initialStep: latest === undefined ? "provider" : "model",
    });
    setSetupOpen(true);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("connection");
        return next;
      },
      { replace: true },
    );
  }, [
    connectionParam,
    connectionVersionsMap,
    setSearchParams,
    versionsOverviewQuery.isPending,
  ]);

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
        subtitle="Choose and manage the AI models your agents use."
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
            <Link to="/models/connections">AI providers</Link> explain
            credentials and endpoints.
          </p>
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
            lifecycleFilter={lifecycleFilter}
            onLifecycleFilterChange={setLifecycleFilter}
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
              canWrite={canWrite}
              canAdmin={canAdmin}
              onCompleteSetup={(profileId) => {
                const versions =
                  profileVersions.find((p) => p.profileId === profileId)
                    ?.versions ?? [];
                openSetup(
                  buildProfileSetupResumeState(
                    profileId,
                    resolveProfileConfigurationStatus(versions),
                  ),
                );
              }}
              onTestModel={(profileId) => {
                openSetup({
                  profileId,
                  initialStep: "test",
                });
              }}
            />
          )}
          <p className="muted models-v2-hint">
            <Link to="/models/connections">AI providers</Link> manage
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
