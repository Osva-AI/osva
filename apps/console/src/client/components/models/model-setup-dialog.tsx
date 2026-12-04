import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import { OperatorGuidancePanel } from "../operator/operator-guidance";
import { Button } from "../ui/button";
import { SelectField, TextField } from "../ui/field";
import { useAuthContextQuery } from "../../hooks/use-auth-context";
import {
  connectionVersionsMapFromOverview,
  useModelConnectionsVersionsOverviewQuery,
} from "../../hooks/use-model-connections-overview";
import {
  useCreateModelProfileMutation,
  useCreateModelProviderConnectionMutation,
  useModelProfilesListQuery,
  useModelProviderConnectionsListQuery,
  type ModelProfileVersionResource,
  type ModelProviderConnectionVersionResource,
} from "../../hooks/use-models";
import { ConsoleApiError, workspaceMutationFetch } from "../../lib/console-api";
import { useWorkspaceQueryScope } from "../../hooks/use-workspace-query-scope";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
} from "../../lib/operator-diagnostics";
import type { OperatorGuidance } from "../../lib/operator-diagnostics";
import {
  dedupeResourceKey,
  MODEL_PROVIDER_OPTIONS,
  MODEL_SETUP_STEPS,
  providerOptionForId,
  slugModelResourceKeyFromName,
  type ModelProviderId,
  type ModelSetupResumeState,
  type ModelSetupStepId,
} from "../../lib/model-guided-setup";
import { ProviderLogo } from "./provider-logo";
import { ModelsIconClose } from "./models-ui-icons";
import {
  describeModelsExecuteRoleRequirement,
  formatModelProviderLabel,
  summarizeConnectionVersionOption,
} from "../../lib/model-resource-presentation";
import {
  roleCanExecuteControlPlaneActions,
  roleCanWriteControlPlaneResources,
} from "../../lib/permissions";

export type ModelSetupDialogMode = "full" | "connection_only";

export type { ModelSetupResumeState };

export function ModelSetupDialog(props: {
  readonly open: boolean;
  readonly mode?: ModelSetupDialogMode;
  readonly resume?: ModelSetupResumeState;
  readonly onClose: () => void;
  readonly onSaved?: () => void;
}) {
  const mode = props.mode ?? "full";
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceQueryScope();
  const authQuery = useAuthContextQuery();
  const connectionsQuery = useModelProviderConnectionsListQuery();
  const profilesQuery = useModelProfilesListQuery();
  const versionsOverviewQuery = useModelConnectionsVersionsOverviewQuery();
  const createConnectionMutation = useCreateModelProviderConnectionMutation();
  const createProfileMutation = useCreateModelProfileMutation();

  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canExecute =
    authQuery.data !== undefined &&
    roleCanExecuteControlPlaneActions(authQuery.data.role);

  const [step, setStep] = useState<ModelSetupStepId>("provider");
  const [savedConnectionId, setSavedConnectionId] = useState<
    string | undefined
  >();
  const [savedConnectionVersionId, setSavedConnectionVersionId] = useState<
    string | undefined
  >();
  const [savedProfileId, setSavedProfileId] = useState<string | undefined>();
  const [savedProfileVersionId, setSavedProfileVersionId] = useState<
    string | undefined
  >();

  const [useExistingConnection, setUseExistingConnection] = useState(false);
  const [provider, setProvider] = useState<ModelProviderId>("OPENAI");
  const [connectionName, setConnectionName] = useState("OpenAI connection");
  const [connectionKey, setConnectionKey] = useState("openai-connection");
  const [connectionKeyTouched, setConnectionKeyTouched] = useState(false);
  const [existingConnectionId, setExistingConnectionId] = useState("");
  const [existingConnectionVersionId, setExistingConnectionVersionId] =
    useState("");

  const [credentialRef, setCredentialRef] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);

  const [profileName, setProfileName] = useState("");
  const [profileKey, setProfileKey] = useState("");
  const [profileKeyTouched, setProfileKeyTouched] = useState(false);
  const [modelId, setModelId] = useState("");

  const [testOutcome, setTestOutcome] = useState<
    "not_tested" | "testing" | "passed" | "failed"
  >("not_tested");
  const [testGuidance, setTestGuidance] = useState<
    OperatorGuidance | undefined
  >();
  const [stepError, setStepError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const savedResourcesRef = useRef<{
    connectionId?: string;
    connectionVersionId?: string;
    profileId?: string;
    profileVersionId?: string;
  }>({});

  const connectionVersionsMap = useMemo(
    () => connectionVersionsMapFromOverview(versionsOverviewQuery.data),
    [versionsOverviewQuery.data],
  );

  const takenConnectionKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const connection of connectionsQuery.data?.connections ?? []) {
      keys.add(connection.key);
    }
    return keys;
  }, [connectionsQuery.data?.connections]);

  const takenProfileKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const profile of profilesQuery.data?.modelProfiles ?? []) {
      keys.add(profile.key);
    }
    return keys;
  }, [profilesQuery.data?.modelProfiles]);

  const providerMeta = providerOptionForId(provider);

  const visibleSteps = useMemo(() => {
    if (mode === "connection_only") {
      return MODEL_SETUP_STEPS.filter((s) => s.id === "provider");
    }
    return MODEL_SETUP_STEPS;
  }, [mode]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const resume = props.resume;
    setStep(resume?.initialStep ?? "provider");
    savedResourcesRef.current = {
      connectionId: resume?.connectionId,
      connectionVersionId: resume?.connectionVersionId,
      profileId: resume?.profileId,
      profileVersionId: resume?.profileVersionId,
    };
    setSavedConnectionId(resume?.connectionId);
    setSavedConnectionVersionId(resume?.connectionVersionId);
    setSavedProfileId(resume?.profileId);
    setSavedProfileVersionId(resume?.profileVersionId);
    setStepError(undefined);
    setTestOutcome("not_tested");
    setTestGuidance(undefined);
    if (resume?.connectionId !== undefined) {
      if (resume.connectionVersionId !== undefined) {
        setUseExistingConnection(true);
        setExistingConnectionId(resume.connectionId);
        setExistingConnectionVersionId(resume.connectionVersionId);
      } else {
        setUseExistingConnection(false);
      }
    }
    panelRef.current?.focus();
  }, [props.open, props.resume]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const resume = props.resume;
    if (
      resume?.connectionId !== undefined &&
      resume.connectionVersionId === undefined
    ) {
      const connection = connectionsQuery.data?.connections.find(
        (item) => item.id === resume.connectionId,
      );
      if (connection !== undefined) {
        setConnectionName(connection.name);
        setProvider(connection.provider as ModelProviderId);
        setConnectionKey(connection.key);
        setConnectionKeyTouched(true);
      }
    }
    if (resume?.profileId !== undefined) {
      const profile = profilesQuery.data?.modelProfiles.find(
        (item) => item.id === resume.profileId,
      );
      if (profile !== undefined) {
        setProfileName(profile.name);
        setProfileKey(profile.key);
        setProfileKeyTouched(true);
      }
    }
  }, [
    connectionsQuery.data?.connections,
    profilesQuery.data?.modelProfiles,
    props.open,
    props.resume,
  ]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const resume = props.resume;
    if (
      resume?.initialStep !== "model" ||
      resume.profileId === undefined ||
      (savedResourcesRef.current.connectionVersionId?.length ?? 0) > 0 ||
      (savedConnectionVersionId?.length ?? 0) > 0
    ) {
      return;
    }
    const connections = connectionsQuery.data?.connections ?? [];
    if (connections.length !== 1) {
      return;
    }
    const connection = connections[0];
    if (connection === undefined) {
      return;
    }
    const versions = connectionVersionsMap.get(connection.id) ?? [];
    if (versions.length !== 1) {
      return;
    }
    const versionId = versions[0]?.id;
    if (versionId === undefined) {
      return;
    }
    savedResourcesRef.current.connectionId = connection.id;
    savedResourcesRef.current.connectionVersionId = versionId;
    setSavedConnectionId(connection.id);
    setSavedConnectionVersionId(versionId);
    setExistingConnectionId(connection.id);
    setExistingConnectionVersionId(versionId);
    setUseExistingConnection(true);
    setProvider(connection.provider as ModelProviderId);
  }, [
    connectionVersionsMap,
    connectionsQuery.data?.connections,
    props.open,
    props.resume,
    savedConnectionVersionId,
  ]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [props.open]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        props.onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [props.open, props.onClose]);

  useEffect(() => {
    if (connectionKeyTouched) {
      return;
    }
    setConnectionKey(slugModelResourceKeyFromName(connectionName));
  }, [connectionName, connectionKeyTouched]);

  useEffect(() => {
    if (profileKeyTouched) {
      return;
    }
    setProfileKey(slugModelResourceKeyFromName(profileName));
  }, [profileName, profileKeyTouched]);

  useEffect(() => {
    const meta = providerOptionForId(provider);
    if (meta === undefined) {
      return;
    }
    setModelId(meta.modelExample);
    setCredentialRef(meta.credentialPlaceholder);
    setConnectionName(`${meta.label} connection`);
    if (!connectionKeyTouched) {
      setConnectionKey(
        slugModelResourceKeyFromName(`${meta.label} connection`),
      );
    }
  }, [provider]);

  const existingVersionOptions = useMemo(() => {
    if (existingConnectionId.length === 0) {
      return [];
    }
    const connection = connectionsQuery.data?.connections.find(
      (c) => c.id === existingConnectionId,
    );
    const versions = connectionVersionsMap.get(existingConnectionId) ?? [];
    return versions.map((version) => ({
      id: version.id,
      label: summarizeConnectionVersionOption({
        connectionName: connection?.name ?? "Connection",
        version,
      }),
      provider: version.provider,
    }));
  }, [
    connectionVersionsMap,
    connectionsQuery.data?.connections,
    existingConnectionId,
  ]);

  useEffect(() => {
    if (existingVersionOptions.length === 0) {
      return;
    }
    if (
      existingConnectionVersionId.length === 0 ||
      !existingVersionOptions.some((o) => o.id === existingConnectionVersionId)
    ) {
      setExistingConnectionVersionId(existingVersionOptions[0]?.id ?? "");
    }
    const selected = existingVersionOptions.find(
      (o) => o.id === existingConnectionVersionId,
    );
    if (selected !== undefined) {
      setProvider(selected.provider as ModelProviderId);
    }
  }, [existingConnectionVersionId, existingVersionOptions]);

  if (!props.open) {
    return null;
  }

  const stepMeta = MODEL_SETUP_STEPS.find((s) => s.id === step);
  const stepIndex = visibleSteps.findIndex((s) => s.id === step);

  async function ensureConnectionResources(): Promise<{
    connectionId: string;
    connectionVersionId: string;
    providerId: string;
  }> {
    if (useExistingConnection) {
      if (
        existingConnectionId.length === 0 ||
        existingConnectionVersionId.length === 0
      ) {
        throw new Error("Select a connection and configuration version.");
      }
      const connection = connectionsQuery.data?.connections.find(
        (c) => c.id === existingConnectionId,
      );
      if (connection === undefined) {
        throw new Error("Selected connection is no longer available.");
      }
      savedResourcesRef.current.connectionId = existingConnectionId;
      savedResourcesRef.current.connectionVersionId =
        existingConnectionVersionId;
      setSavedConnectionId(existingConnectionId);
      setSavedConnectionVersionId(existingConnectionVersionId);
      return {
        connectionId: existingConnectionId,
        connectionVersionId: existingConnectionVersionId,
        providerId: connection.provider,
      };
    }

    let connectionId =
      savedResourcesRef.current.connectionId ?? savedConnectionId;
    if (connectionId === undefined) {
      const key = dedupeResourceKey(connectionKey.trim(), takenConnectionKeys);
      const created = await createConnectionMutation.mutateAsync({
        key,
        name: connectionName.trim(),
        provider,
      });
      connectionId = created.id;
      savedResourcesRef.current.connectionId = connectionId;
      setSavedConnectionId(connectionId);
      await invalidateModelConnectionQueries();
    }

    let connectionVersionId =
      savedResourcesRef.current.connectionVersionId ?? savedConnectionVersionId;
    if (connectionVersionId === undefined) {
      const append = await appendConnectionVersion(connectionId);
      connectionVersionId = append.id;
      savedResourcesRef.current.connectionVersionId = connectionVersionId;
      setSavedConnectionVersionId(connectionVersionId);
      await invalidateModelConnectionQueries();
    }

    return { connectionId, connectionVersionId, providerId: provider };
  }

  async function appendConnectionVersion(
    connectionId: string,
  ): Promise<ModelProviderConnectionVersionResource> {
    const body = {
      ...(baseUrl.trim().length > 0
        ? {
            endpoint: {
              baseUrl: baseUrl.trim(),
              allowPrivateNetworks: allowPrivate,
            },
          }
        : {}),
      ...(credentialRef.trim().length > 0
        ? { credentialRef: { key: credentialRef.trim() } }
        : {}),
    };
    return workspaceMutationFetch<ModelProviderConnectionVersionResource>(
      `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      { workspaceId },
    );
  }

  async function invalidateModelConnectionQueries(): Promise<void> {
    await queryClient.invalidateQueries({
      queryKey: ["model-provider-connections", workspaceId],
    });
  }

  async function invalidateModelProfileQueries(): Promise<void> {
    await queryClient.invalidateQueries({
      queryKey: ["model-profiles", workspaceId],
    });
  }

  async function ensureProfileResources(input: {
    connectionVersionId: string;
    providerId: string;
  }): Promise<{ profileId: string; profileVersionId: string }> {
    let profileId = savedResourcesRef.current.profileId ?? savedProfileId;
    if (profileId === undefined) {
      const key = dedupeResourceKey(profileKey.trim(), takenProfileKeys);
      const created = await createProfileMutation.mutateAsync({
        key,
        name: profileName.trim(),
      });
      profileId = created.id;
      savedResourcesRef.current.profileId = profileId;
      setSavedProfileId(profileId);
    }

    let profileVersionId =
      savedResourcesRef.current.profileVersionId ?? savedProfileVersionId;
    if (profileVersionId === undefined) {
      const version = await workspaceMutationFetch<ModelProfileVersionResource>(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            provider: input.providerId,
            model: modelId.trim(),
            modelProviderConnectionVersionId: input.connectionVersionId,
          }),
        },
        { workspaceId },
      );
      profileVersionId = version.id;
      savedResourcesRef.current.profileVersionId = profileVersionId;
      setSavedProfileVersionId(profileVersionId);
      await invalidateModelProfileQueries();
    }

    return { profileId, profileVersionId };
  }

  async function handleProviderContinue(): Promise<void> {
    if (!canWrite) {
      setStepError("You need write access to save provider configuration.");
      return;
    }
    if (
      !useExistingConnection &&
      savedResourcesRef.current.connectionId === undefined &&
      savedConnectionId === undefined
    ) {
      if (connectionName.trim().length === 0) {
        setStepError("Connection name is required.");
        return;
      }
      if (connectionKey.trim().length === 0) {
        setStepError("Identifier is required.");
        return;
      }
    }
    setIsSubmitting(true);
    setStepError(undefined);
    try {
      const result = await ensureConnectionResources();
      void versionsOverviewQuery.refetch();
      props.onSaved?.();
      if (mode === "connection_only") {
        setStep("complete");
      } else {
        setProvider(result.providerId as ModelProviderId);
        setStep("model");
      }
    } catch (error) {
      setStepError(describeSetupError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleModelContinue(): Promise<void> {
    if (!canWrite) {
      setStepError("You need write access to save the model configuration.");
      return;
    }
    if (profileName.trim().length === 0) {
      setStepError("Model profile name is required.");
      return;
    }
    if (modelId.trim().length === 0) {
      setStepError("AI model identifier is required.");
      return;
    }
    const connectionVersionId =
      savedResourcesRef.current.connectionVersionId ??
      savedConnectionVersionId ??
      existingConnectionVersionId;
    const connectionId =
      savedResourcesRef.current.connectionId ??
      savedConnectionId ??
      existingConnectionId;
    if (
      (connectionVersionId?.length ?? 0) === 0 ||
      (connectionId?.length ?? 0) === 0
    ) {
      setStepError("Complete provider setup before choosing a model.");
      return;
    }
    const connection = connectionsQuery.data?.connections.find(
      (c) => c.id === connectionId,
    );
    const providerId = connection?.provider ?? provider;
    setIsSubmitting(true);
    setStepError(undefined);
    try {
      await ensureProfileResources({
        connectionVersionId,
        providerId,
      });
      props.onSaved?.();
      setStep("test");
    } catch (error) {
      setStepError(describeSetupError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function runConnectivityTest(): Promise<void> {
    if (!canExecute) {
      setStepError(describeModelsExecuteRoleRequirement());
      return;
    }
    const connectionId =
      savedResourcesRef.current.connectionId ??
      savedConnectionId ??
      existingConnectionId;
    const versionId =
      savedResourcesRef.current.connectionVersionId ??
      savedConnectionVersionId ??
      existingConnectionVersionId;
    if ((connectionId?.length ?? 0) === 0 || (versionId?.length ?? 0) === 0) {
      setStepError("Save provider configuration before testing.");
      return;
    }
    setIsTesting(true);
    setTestOutcome("testing");
    setTestGuidance(undefined);
    setStepError(undefined);
    try {
      const result = await workspaceMutationFetch<{
        status: "READY" | "FAILED";
        code?: string;
      }>(
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(versionId)}/test`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: modelId.trim() }),
        },
        { workspaceId },
      );
      const guidance = describeModelConnectivityResult({
        status: result.status,
        code: result.code,
      });
      setTestGuidance(guidance);
      setTestOutcome(result.status === "READY" ? "passed" : "failed");
    } catch (error) {
      setTestOutcome("failed");
      setTestGuidance(
        describeConsoleApiError(error, "model_connectivity") ??
          (error instanceof ConsoleApiError
            ? {
                title: "Connectivity test failed",
                explanation: error.message,
                nextSteps: [
                  "Check credential references and model identifier.",
                ],
                severity: "error",
                recoverable: true,
              }
            : {
                title: "Connectivity test failed",
                explanation:
                  error instanceof Error ? error.message : "Unexpected error.",
                nextSteps: ["Retry the connectivity test."],
                severity: "error",
                recoverable: true,
              }),
      );
    } finally {
      setIsTesting(false);
    }
  }

  function handleTestContinue(): void {
    setStep("complete");
  }

  function describeSetupError(error: unknown): string {
    if (error instanceof ConsoleApiError) {
      if (error.status === 409) {
        return "That identifier is already in use. Adjust the identifier and try again.";
      }
      return error.message;
    }
    if (error instanceof Error) {
      return error.message;
    }
    return "Something went wrong. Try again.";
  }

  const savedBannerMessage =
    mode === "connection_only"
      ? "Your provider connection has been saved."
      : "Your model configuration has been saved.";
  const showSavedBanner =
    step !== "complete" &&
    (savedProfileVersionId !== undefined ||
      (mode === "connection_only" && savedConnectionVersionId !== undefined));
  const savedBanner = (
    <p className="models-setup-saved-banner" role="status">
      {savedBannerMessage}
    </p>
  );

  return createPortal(
    <div className="dialog-root models-setup-dialog-root">
      <DialogOverlay onClose={props.onClose} />
      <div
        ref={panelRef}
        className="dialog-panel models-setup-dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        data-testid="model-setup-dialog"
      >
        <header className="models-setup-dialog-header">
          <div className="models-setup-dialog-heading">
            <h2 id={titleId} className="dialog-title">
              {mode === "connection_only"
                ? "Connect AI provider"
                : "Set up a model"}
            </h2>
            <button
              type="button"
              className="models-setup-dialog-close"
              aria-label="Close setup"
              onClick={props.onClose}
            >
              <ModelsIconClose />
            </button>
          </div>
          <p id={descriptionId} className="dialog-description">
            {stepMeta?.summary ?? "Guided setup using your workspace APIs."}
          </p>
        </header>

        <nav
          className="models-setup-stepper-compact"
          aria-label="Model setup progress"
        >
          <ol>
            {visibleSteps.map((setupStep, index) => {
              const visual =
                setupStep.id === step
                  ? "current"
                  : index < stepIndex
                    ? "complete"
                    : "upcoming";
              return (
                <li
                  key={setupStep.id}
                  className={`models-setup-stepper-item is-${visual}`}
                  aria-current={setupStep.id === step ? "step" : undefined}
                >
                  <span
                    className="models-setup-stepper-index"
                    aria-hidden="true"
                  >
                    {visual === "complete" ? "✓" : index + 1}
                  </span>
                  <span className="models-setup-stepper-label">
                    {setupStep.title}
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {showSavedBanner ? savedBanner : null}

        <div className="models-setup-dialog-body models-setup-step-panel">
          {step === "provider" ? (
            <ProviderStep
              canWrite={canWrite}
              useExistingConnection={useExistingConnection}
              onUseExistingChange={setUseExistingConnection}
              provider={provider}
              onProviderChange={setProvider}
              connectionName={connectionName}
              onConnectionNameChange={setConnectionName}
              connectionKey={connectionKey}
              onConnectionKeyChange={(value) => {
                setConnectionKeyTouched(true);
                setConnectionKey(value);
              }}
              credentialRef={credentialRef}
              onCredentialRefChange={setCredentialRef}
              baseUrl={baseUrl}
              onBaseUrlChange={setBaseUrl}
              allowPrivate={allowPrivate}
              onAllowPrivateChange={setAllowPrivate}
              existingConnectionId={existingConnectionId}
              onExistingConnectionIdChange={setExistingConnectionId}
              existingConnectionVersionId={existingConnectionVersionId}
              onExistingConnectionVersionIdChange={
                setExistingConnectionVersionId
              }
              connections={connectionsQuery.data?.connections ?? []}
              existingVersionOptions={existingVersionOptions}
              providerMeta={providerMeta}
              completingExistingConnection={
                savedConnectionId !== undefined && !useExistingConnection
              }
              completingConnectionName={
                connectionsQuery.data?.connections.find(
                  (item) => item.id === savedConnectionId,
                )?.name
              }
            />
          ) : null}

          {step === "model" ? (
            <ModelStep
              providerLabel={formatModelProviderLabel(
                connectionsQuery.data?.connections.find(
                  (c) => c.id === (savedConnectionId ?? existingConnectionId),
                )?.provider ?? provider,
              )}
              connectionName={
                connectionsQuery.data?.connections.find(
                  (c) => c.id === (savedConnectionId ?? existingConnectionId),
                )?.name ?? "Connection"
              }
              profileName={profileName}
              onProfileNameChange={setProfileName}
              profileKey={profileKey}
              onProfileKeyChange={(value) => {
                setProfileKeyTouched(true);
                setProfileKey(value);
              }}
              modelId={modelId}
              onModelIdChange={setModelId}
              providerMeta={providerMeta}
            />
          ) : null}

          {step === "test" ? (
            <TestStep
              canExecute={canExecute}
              providerLabel={formatModelProviderLabel(provider)}
              connectionName={
                connectionsQuery.data?.connections.find(
                  (c) => c.id === (savedConnectionId ?? existingConnectionId),
                )?.name ?? connectionName
              }
              modelId={modelId}
              testOutcome={testOutcome}
              testGuidance={testGuidance}
              onRunTest={() => void runConnectivityTest()}
              testPending={isTesting}
            />
          ) : null}

          {step === "complete" ? (
            <CompleteStep
              mode={mode}
              profileName={profileName}
              provider={provider}
              providerLabel={formatModelProviderLabel(provider)}
              modelId={modelId}
              connectionName={
                connectionsQuery.data?.connections.find(
                  (c) => c.id === (savedConnectionId ?? existingConnectionId),
                )?.name ?? connectionName
              }
              testOutcome={testOutcome}
              savedConnectionVersionId={savedConnectionVersionId}
            />
          ) : null}
        </div>

        {stepError !== undefined ? (
          <p className="models-setup-step-error" role="alert">
            {stepError}
          </p>
        ) : null}

        <div className="dialog-actions models-setup-dialog-actions">
          {step === "complete" ? null : (
            <>
              <Button type="button" variant="ghost" onClick={props.onClose}>
                Cancel
              </Button>
              {step === "provider" ? (
                <Button
                  type="button"
                  variant="primary"
                  loading={isSubmitting || createConnectionMutation.isPending}
                  disabled={!canWrite}
                  onClick={() => void handleProviderContinue()}
                >
                  {mode === "connection_only"
                    ? "Save & continue"
                    : useExistingConnection
                      ? "Continue"
                      : "Save & continue"}
                </Button>
              ) : null}
              {step === "model" ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={() => setStep("provider")}
                  >
                    Back
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    loading={isSubmitting}
                    disabled={!canWrite}
                    onClick={() => void handleModelContinue()}
                  >
                    Save & continue
                  </Button>
                </>
              ) : null}
              {step === "test" ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isTesting}
                    onClick={() => setStep("model")}
                  >
                    Back
                  </Button>
                  {testOutcome === "passed" ? (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleTestContinue}
                    >
                      Finish
                    </Button>
                  ) : testOutcome === "failed" ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isTesting}
                        onClick={handleTestContinue}
                      >
                        Finish without success
                      </Button>
                      {canExecute ? (
                        <Button
                          type="button"
                          variant="primary"
                          loading={isTesting}
                          onClick={() => void runConnectivityTest()}
                        >
                          Retry test
                        </Button>
                      ) : null}
                    </>
                  ) : testOutcome === "testing" ? null : (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isTesting}
                        onClick={handleTestContinue}
                      >
                        Finish without testing
                      </Button>
                      {canExecute ? (
                        <Button
                          type="button"
                          variant="primary"
                          loading={isTesting}
                          onClick={() => void runConnectivityTest()}
                        >
                          Test connection
                        </Button>
                      ) : null}
                    </>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function DialogOverlay(props: { readonly onClose: () => void }) {
  return (
    <button
      type="button"
      className="dialog-overlay"
      aria-label="Close dialog"
      onClick={props.onClose}
    />
  );
}

function ProviderStep(props: {
  readonly canWrite: boolean;
  readonly useExistingConnection: boolean;
  readonly onUseExistingChange: (value: boolean) => void;
  readonly provider: ModelProviderId;
  readonly onProviderChange: (value: ModelProviderId) => void;
  readonly connectionName: string;
  readonly onConnectionNameChange: (value: string) => void;
  readonly connectionKey: string;
  readonly onConnectionKeyChange: (value: string) => void;
  readonly credentialRef: string;
  readonly onCredentialRefChange: (value: string) => void;
  readonly baseUrl: string;
  readonly onBaseUrlChange: (value: string) => void;
  readonly allowPrivate: boolean;
  readonly onAllowPrivateChange: (value: boolean) => void;
  readonly existingConnectionId: string;
  readonly onExistingConnectionIdChange: (value: string) => void;
  readonly existingConnectionVersionId: string;
  readonly onExistingConnectionVersionIdChange: (value: string) => void;
  readonly connections: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly provider: string;
    readonly key: string;
  }>;
  readonly existingVersionOptions: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
  }>;
  readonly providerMeta: ReturnType<typeof providerOptionForId>;
  readonly completingExistingConnection?: boolean;
  readonly completingConnectionName?: string;
}) {
  const hasExisting = props.connections.length > 0;

  return (
    <div className="models-setup-provider-step stack">
      {!props.canWrite ? (
        <p className="muted" role="status">
          Read-only: you can review this flow but cannot save changes.
        </p>
      ) : null}

      {hasExisting ? (
        <fieldset className="models-setup-mode-fieldset">
          <legend className="models-setup-fieldset-legend">
            Provider access
          </legend>
          <label className="models-setup-radio">
            <input
              type="radio"
              name="connection-mode"
              checked={!props.useExistingConnection}
              onChange={() => props.onUseExistingChange(false)}
            />
            Connect a new provider
          </label>
          <label className="models-setup-radio">
            <input
              type="radio"
              name="connection-mode"
              checked={props.useExistingConnection}
              onChange={() => props.onUseExistingChange(true)}
            />
            Use an existing connection
          </label>
        </fieldset>
      ) : null}

      {props.useExistingConnection && hasExisting ? (
        <div className="filters models-v2-filters">
          <SelectField
            id="setup-existing-connection"
            label="Connection"
            value={props.existingConnectionId}
            onChange={(event) =>
              props.onExistingConnectionIdChange(event.target.value)
            }
          >
            <option value="">Select connection…</option>
            {props.connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.name} (
                {formatModelProviderLabel(connection.provider)})
              </option>
            ))}
          </SelectField>
          <SelectField
            id="setup-existing-connection-version"
            label="Configuration version"
            value={props.existingConnectionVersionId}
            disabled={props.existingVersionOptions.length === 0}
            onChange={(event) =>
              props.onExistingConnectionVersionIdChange(event.target.value)
            }
          >
            <option value="">Select version…</option>
            {props.existingVersionOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </SelectField>
          {props.existingConnectionId.length > 0 &&
          props.existingVersionOptions.length === 0 ? (
            <p className="muted" role="status">
              This connection has no configuration yet. Complete it from
              Provider connections or switch to a new connection.
            </p>
          ) : null}
        </div>
      ) : (
        <>
          {props.completingExistingConnection ? (
            <p className="models-setup-resume-hint" role="status">
              Finishing setup for{" "}
              <strong>
                {props.completingConnectionName ?? "this connection"}
              </strong>
              . Save credential or endpoint settings to create a configuration
              version.
            </p>
          ) : (
            <>
              <ProviderGrid
                provider={props.provider}
                onProviderChange={props.onProviderChange}
              />
              <TextField
                id="setup-connection-name"
                label="Connection name"
                required
                value={props.connectionName}
                onChange={(event) =>
                  props.onConnectionNameChange(event.target.value)
                }
              />
            </>
          )}
          <TextField
            id="setup-credential-ref"
            label="Credential reference"
            hint="Use the secret name from your OSVA deployment configuration."
            value={props.credentialRef}
            onChange={(event) =>
              props.onCredentialRefChange(event.target.value)
            }
            placeholder={props.providerMeta?.credentialPlaceholder}
            autoComplete="off"
          />
          <p className="models-setup-credential-help muted">
            Ask your deployment administrator for the credential reference name
            (for example in environment or secrets configuration). OSVA stores
            references only — never paste an API key here.
          </p>
          <details className="models-v2-tech-details models-setup-advanced">
            <summary>Advanced configuration</summary>
            <div className="filters models-v2-filters">
              <TextField
                id="setup-connection-key"
                label="Identifier"
                hint="Unique in this workspace. Not your API key."
                value={props.connectionKey}
                onChange={(event) =>
                  props.onConnectionKeyChange(event.target.value)
                }
              />
              <TextField
                id="setup-connection-endpoint"
                label="Custom API endpoint"
                hint="Leave empty to use the provider default."
                value={props.baseUrl}
                onChange={(event) => props.onBaseUrlChange(event.target.value)}
                placeholder="https://litellm.example.com/v1"
              />
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={props.allowPrivate}
                  onChange={(event) =>
                    props.onAllowPrivateChange(event.target.checked)
                  }
                />
                Allow private or loopback networks for this endpoint
              </label>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function ProviderGrid(props: {
  readonly provider: ModelProviderId;
  readonly onProviderChange: (value: ModelProviderId) => void;
}) {
  return (
    <div
      className="models-setup-provider-grid"
      role="radiogroup"
      aria-label="AI provider"
    >
      {MODEL_PROVIDER_OPTIONS.map((option) => {
        const selected = props.provider === option.id;
        return (
          <button
            key={option.id}
            type="button"
            className={`models-setup-provider-card${selected ? " is-selected" : ""}`}
            aria-pressed={selected}
            onClick={() => {
              props.onProviderChange(option.id);
            }}
          >
            <ProviderLogo
              provider={option.id}
              size="md"
              className="models-setup-provider-card-icon"
            />
            <span className="models-setup-provider-card-label">
              {option.label}
            </span>
            <span className="muted models-setup-provider-card-desc">
              {option.description}
            </span>
            {selected ? (
              <span
                className="models-setup-provider-card-check"
                aria-hidden="true"
              >
                ✓
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function ModelStep(props: {
  readonly providerLabel: string;
  readonly connectionName: string;
  readonly profileName: string;
  readonly onProfileNameChange: (value: string) => void;
  readonly profileKey: string;
  readonly onProfileKeyChange: (value: string) => void;
  readonly modelId: string;
  readonly onModelIdChange: (value: string) => void;
  readonly providerMeta: ReturnType<typeof providerOptionForId>;
}) {
  return (
    <div className="stack">
      <p className="muted models-setup-context" role="status">
        Provider: <strong>{props.providerLabel}</strong> · Connection:{" "}
        <strong>{props.connectionName}</strong>
      </p>
      <TextField
        id="setup-profile-name"
        label="Model profile name"
        hint="A recognizable name for agents, e.g. Customer support model."
        required
        value={props.profileName}
        onChange={(event) => props.onProfileNameChange(event.target.value)}
        placeholder="Customer support model"
      />
      <TextField
        id="setup-model-id"
        label="AI model"
        hint={props.providerMeta?.modelHint}
        required
        value={props.modelId}
        onChange={(event) => props.onModelIdChange(event.target.value)}
        placeholder={props.providerMeta?.modelExample}
      />
      {props.providerMeta !== undefined ? (
        <p className="muted">
          Example:{" "}
          <span className="mono">{props.providerMeta.modelExample}</span> ·{" "}
          <a href={props.providerMeta.docsUrl} target="_blank" rel="noreferrer">
            Provider documentation
          </a>
        </p>
      ) : null}
      <details className="models-v2-tech-details models-setup-advanced">
        <summary>Advanced configuration</summary>
        <TextField
          id="setup-profile-key"
          label="Identifier"
          hint="Unique model profile identifier in this workspace."
          value={props.profileKey}
          onChange={(event) => props.onProfileKeyChange(event.target.value)}
        />
      </details>
    </div>
  );
}

function TestStep(props: {
  readonly canExecute: boolean;
  readonly providerLabel: string;
  readonly connectionName: string;
  readonly modelId: string;
  readonly testOutcome: "not_tested" | "testing" | "passed" | "failed";
  readonly testGuidance: OperatorGuidance | undefined;
  readonly onRunTest: () => void;
  readonly testPending: boolean;
}) {
  return (
    <div className="stack">
      <dl className="models-kv-summary models-setup-test-summary">
        <div className="models-kv-row">
          <dt>Provider</dt>
          <dd>{props.providerLabel}</dd>
        </div>
        <div className="models-kv-row">
          <dt>Connection</dt>
          <dd>{props.connectionName}</dd>
        </div>
        <div className="models-kv-row">
          <dt>Model</dt>
          <dd className="mono">{props.modelId}</dd>
        </div>
      </dl>
      <p className="muted models-setup-test-note">
        Testing sends a small inference request through OSVA and may incur
        provider charges.
      </p>
      {!props.canExecute ? (
        <p className="muted" role="status">
          {describeModelsExecuteRoleRequirement()}
        </p>
      ) : null}
      <p className="models-setup-test-status" role="status">
        {props.testOutcome === "not_tested"
          ? "Not tested yet"
          : props.testOutcome === "testing"
            ? "Testing…"
            : props.testOutcome === "passed"
              ? "Test passed"
              : "Test failed"}
      </p>
      {props.testGuidance !== undefined ? (
        <OperatorGuidancePanel
          guidance={props.testGuidance}
          testId="model-setup-test-guidance"
        />
      ) : null}
    </div>
  );
}

function CompleteStep(props: {
  readonly mode: ModelSetupDialogMode;
  readonly profileName: string;
  readonly provider: ModelProviderId;
  readonly providerLabel: string;
  readonly modelId: string;
  readonly connectionName: string;
  readonly testOutcome: "not_tested" | "testing" | "passed" | "failed";
  readonly savedConnectionVersionId: string | undefined;
}) {
  const connectivityLabel =
    props.testOutcome === "passed"
      ? "Test passed"
      : props.testOutcome === "failed"
        ? "Test failed"
        : "Not verified";
  return (
    <div className="models-setup-complete stack">
      <span className="models-setup-complete-icon" aria-hidden="true">
        ✓
      </span>
      <p className="models-setup-complete-title" role="status">
        {props.mode === "connection_only"
          ? "Provider connection saved"
          : "Your model is configured"}
      </p>
      <p className="muted">
        {props.mode === "connection_only"
          ? "You can add a model that uses this connection next."
          : "Use this profile when publishing agents in Agent Studio."}
      </p>
      {props.mode === "full" ? (
        <div className="models-setup-complete-card">
          <div className="models-setup-complete-card-head">
            <ProviderLogo provider={props.provider} size="lg" />
            <div>
              <p className="models-setup-complete-card-title">
                {props.profileName || "—"}
              </p>
              <p className="mono models-setup-complete-card-model">
                {props.modelId}
              </p>
            </div>
          </div>
          <dl className="models-kv-summary">
            <div className="models-kv-row">
              <dt>Provider</dt>
              <dd>{props.providerLabel}</dd>
            </div>
            <div className="models-kv-row">
              <dt>Connection</dt>
              <dd>{props.connectionName}</dd>
            </div>
            <div className="models-kv-row">
              <dt>Configuration version</dt>
              <dd>Saved</dd>
            </div>
            <div className="models-kv-row">
              <dt>Connectivity</dt>
              <dd>{connectivityLabel}</dd>
            </div>
          </dl>
          {props.testOutcome !== "passed" ? (
            <p className="models-setup-connectivity-notice" role="status">
              {props.testOutcome === "failed"
                ? "Connectivity test failed. Configuration is saved but not verified."
                : "Connectivity has not been verified in this setup session."}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="models-setup-complete-actions">
        {props.mode === "full" ? (
          <Link className="button button-primary" to="/agents/new">
            Create an agent
          </Link>
        ) : (
          <Link className="button button-primary" to="/models?setup=model">
            Add a model using this connection
          </Link>
        )}
        <Link className="button button-secondary" to="/models">
          Return to Models
        </Link>
      </div>
    </div>
  );
}
