import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import { Circle, CircleCheck } from "lucide-react";
import { Button } from "../ui/button";
import {
  AnimatedDialogPanel,
  AnimatedDialogRoot,
} from "../ui/animated-dialog-shell";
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
  useProviderModelCatalogQuery,
  type ModelProfileVersionResource,
  type ModelProviderConnectionVersionResource,
} from "../../hooks/use-models";
import { ConsoleApiError, workspaceMutationFetch } from "../../lib/console-api";
import { useWorkspaceQueryScope } from "../../hooks/use-workspace-query-scope";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
  type ModelProviderOperatorActionId,
} from "../../lib/operator-diagnostics";
import type { OperatorGuidance } from "../../lib/operator-diagnostics";
import { catalogDiscoveryGuidanceFromError } from "../../lib/model-provider-operator-errors";
import { OperatorGuidancePanel } from "../operator/operator-guidance";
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
import { AdvancedSettingsDisclosure } from "./advanced-settings-disclosure";
import { ConnectivityResultPanel } from "./connectivity-result-panel";
import { ExistingConnectionField } from "./existing-connection-field";
import {
  ModelsWizardStepper,
  type WizardStepVisual,
} from "./models-wizard-stepper";
import { ProviderAccessOptions } from "./provider-access-options";
import { ProviderLogo } from "./provider-logo";
import { ProviderModelCombobox } from "./provider-model-combobox";
import { ModelsIconClose } from "./models-ui-icons";
import { WizardStepTransition } from "./wizard-step-transition";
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
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);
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
  const [apiKey, setApiKey] = useState("");
  const [authMethod, setAuthMethod] = useState<"api_key" | "external_secret">(
    "api_key",
  );
  const [apiKeyError, setApiKeyError] = useState<string | undefined>();
  const [catalogRefreshNonce, setCatalogRefreshNonce] = useState(0);
  const setupAttemptIdRef = useRef("");
  const preferExistingRef = useRef(false);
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
    credentialId?: string;
    credentialVersionId?: string;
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
    setApiKey("");
    setApiKeyError(undefined);
    setAuthMethod("api_key");
    setCredentialRef("");
    setupAttemptIdRef.current = crypto.randomUUID();
    preferExistingRef.current = false;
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
    setApiKey("");
    setCredentialRef("");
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
    const versions = [
      ...(connectionVersionsMap.get(existingConnectionId) ?? []),
    ].sort((left, right) => right.version - left.version);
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

  const catalogConnectionId =
    savedConnectionId ??
    (useExistingConnection ? existingConnectionId : undefined);
  const catalogVersionId =
    savedConnectionVersionId ??
    (useExistingConnection ? existingConnectionVersionId : undefined);
  useEffect(() => {
    if (!props.open || mode !== "full" || preferExistingRef.current) {
      return;
    }
    if (props.resume?.connectionId !== undefined) {
      return;
    }
    const selectableCount = (connectionsQuery.data?.connections ?? []).filter(
      (connection) => connection.status !== "ARCHIVED",
    ).length;
    if (selectableCount > 0) {
      preferExistingRef.current = true;
      setUseExistingConnection(true);
    }
  }, [
    connectionsQuery.data?.connections,
    mode,
    props.open,
    props.resume?.connectionId,
  ]);

  const catalogQuery = useProviderModelCatalogQuery({
    connectionId: catalogConnectionId,
    connectionVersionId: catalogVersionId,
    refreshNonce: catalogRefreshNonce,
    enabled: props.open && step === "model" && mode === "full",
  });
  const catalogVersionRef = useRef(catalogVersionId);
  useEffect(() => {
    if (catalogVersionRef.current === catalogVersionId) {
      return;
    }
    catalogVersionRef.current = catalogVersionId;
    setModelId("");
    setCatalogRefreshNonce(0);
  }, [catalogVersionId]);

  const catalogGuidance = catalogQuery.isError
    ? catalogDiscoveryGuidanceFromError(catalogQuery.error)
    : undefined;

  function handleSetupOperatorAction(
    action: ModelProviderOperatorActionId,
  ): void {
    if (action === "update_api_key") {
      goToStep("provider");
      window.setTimeout(() => {
        document.getElementById("setup-api-key")?.focus();
      }, 0);
      return;
    }
    if (action === "change_model") {
      document.getElementById("setup-model-id")?.focus();
      return;
    }
    if (action === "retry") {
      if (catalogQuery.isError && step === "model") {
        setCatalogRefreshNonce((nonce) => nonce + 1);
        return;
      }
      if (step === "test") {
        void runConnectivityTest();
      }
    }
  }

  const stepMeta = MODEL_SETUP_STEPS.find((s) => s.id === step);
  const stepIndex = visibleSteps.findIndex((s) => s.id === step);

  function goToStep(next: ModelSetupStepId): void {
    const nextIndex = visibleSteps.findIndex((s) => s.id === next);
    setStepDirection(nextIndex >= stepIndex ? 1 : -1);
    setStep(next);
  }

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

  async function resolveCredentialReference(): Promise<
    | {
        readonly key: string;
        readonly source?: "managed";
        readonly credentialId?: string;
        readonly credentialVersionId?: string;
      }
    | undefined
  > {
    if (authMethod === "external_secret") {
      const key = credentialRef.trim();
      if (key.length === 0) {
        throw new Error(
          "Enter the external secret reference your administrator configured.",
        );
      }
      return { key };
    }

    const savedCredentialId = savedResourcesRef.current.credentialId;
    const savedCredentialVersionId =
      savedResourcesRef.current.credentialVersionId;
    if (
      savedCredentialId !== undefined &&
      savedCredentialVersionId !== undefined
    ) {
      return {
        key: "managed",
        source: "managed",
        credentialId: savedCredentialId,
        credentialVersionId: savedCredentialVersionId,
      };
    }

    const secret = apiKey.trim();
    if (secret.length === 0) {
      throw new Error("Paste your API key.");
    }
    const created = await workspaceMutationFetch<{
      readonly credential: { readonly id: string };
      readonly version: { readonly id: string };
    }>(
      "/api/v1/managed-credentials",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: connectionName.trim() || "Provider API key",
          purpose: "PROVIDER_API_KEY",
          provider,
          secret,
          idempotencyKey: setupAttemptIdRef.current,
          ...(baseUrl.trim().length > 0
            ? {
                allowsCustomEndpoints: true,
                approvedCustomEndpoint: baseUrl.trim(),
              }
            : {}),
        }),
      },
      { workspaceId },
    );
    savedResourcesRef.current.credentialId = created.credential.id;
    savedResourcesRef.current.credentialVersionId = created.version.id;
    setApiKey("");
    return {
      key: "managed",
      source: "managed",
      credentialId: created.credential.id,
      credentialVersionId: created.version.id,
    };
  }

  async function appendConnectionVersion(
    connectionId: string,
  ): Promise<ModelProviderConnectionVersionResource> {
    const credential = await resolveCredentialReference();
    const body = {
      ...(baseUrl.trim().length > 0
        ? {
            endpoint: {
              baseUrl: baseUrl.trim(),
              allowPrivateNetworks: allowPrivate,
              authorizeCredentialUse: true,
            },
          }
        : {}),
      ...(credential !== undefined ? { credentialRef: credential } : {}),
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
      if (
        authMethod === "api_key" &&
        apiKey.trim().length === 0 &&
        savedResourcesRef.current.credentialVersionId === undefined
      ) {
        setApiKeyError("Paste your API key.");
        return;
      }
      if (
        authMethod === "external_secret" &&
        credentialRef.trim().length === 0
      ) {
        setStepError(
          "Enter the external secret reference your administrator configured.",
        );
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
        goToStep("complete");
      } else {
        setProvider(result.providerId as ModelProviderId);
        goToStep("model");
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
      setStepError("Model name is required.");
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
      goToStep("test");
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
    goToStep("complete");
  }

  function closeDialog(): void {
    setApiKey("");
    props.onClose();
  }

  function describeSetupError(error: unknown): string {
    if (error instanceof ConsoleApiError) {
      if (error.status === 503) {
        return "Secure credential storage is not available. Contact your OSVA administrator.";
      }
      if (error.status === 409) {
        return "That identifier is already in use. Adjust the identifier and try again.";
      }
      if (apiKey.length > 0 && error.message.includes(apiKey)) {
        return "OSVA could not verify this connection.";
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

  function stepVisual(setupStepId: string, index: number): WizardStepVisual {
    if (setupStepId === step) {
      return "current";
    }
    return index < stepIndex ? "complete" : "upcoming";
  }

  return createPortal(
    <AnimatedDialogRoot
      open={props.open}
      className="models-setup-dialog-root"
      onOverlayClose={closeDialog}
    >
      <AnimatedDialogPanel
        panelRef={panelRef}
        className="dialog-panel models-setup-dialog-panel"
        role="dialog"
        ariaModal
        ariaLabelledBy={titleId}
        ariaDescribedBy={descriptionId}
        tabIndex={-1}
        testId="model-setup-dialog"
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
              onClick={closeDialog}
            >
              <ModelsIconClose />
            </button>
          </div>
          <p id={descriptionId} className="dialog-description">
            {stepMeta?.summary ?? "Guided setup using your workspace APIs."}
          </p>
        </header>

        {mode === "full" ? (
          <ModelsWizardStepper
            steps={visibleSteps}
            currentStepId={step}
            getVisual={stepVisual}
          />
        ) : null}

        {showSavedBanner ? savedBanner : null}

        <WizardStepTransition stepKey={step} direction={stepDirection}>
          <div className="models-setup-dialog-body">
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
                allowExistingConnection={mode === "full"}
                authMethod={authMethod}
                onAuthMethodChange={setAuthMethod}
                apiKey={apiKey}
                onApiKeyChange={(value) => {
                  setApiKey(value);
                  setApiKeyError(undefined);
                }}
                apiKeyError={apiKeyError}
                credentialSaved={
                  savedResourcesRef.current.credentialVersionId !== undefined
                }
                existingConnectionId={existingConnectionId}
                onExistingConnectionIdChange={setExistingConnectionId}
                existingConnectionVersionId={existingConnectionVersionId}
                onExistingConnectionVersionIdChange={
                  setExistingConnectionVersionId
                }
                connections={(connectionsQuery.data?.connections ?? []).filter(
                  (connection) => connection.status !== "ARCHIVED",
                )}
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
                providerId={provider}
                catalogModels={catalogQuery.data?.models ?? []}
                catalogLoading={
                  catalogQuery.isLoading || catalogQuery.isFetching
                }
                catalogGuidance={catalogGuidance}
                catalogTruncated={catalogQuery.data?.truncated === true}
                onRefreshCatalog={() => {
                  setCatalogRefreshNonce((nonce) => nonce + 1);
                }}
                onOperatorAction={handleSetupOperatorAction}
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
                onOperatorAction={handleSetupOperatorAction}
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
                savedConnectionId={savedConnectionId}
              />
            ) : null}
          </div>
        </WizardStepTransition>

        {stepError !== undefined ? (
          <p className="models-setup-step-error" role="alert">
            {stepError}
          </p>
        ) : null}

        <div className="dialog-actions models-setup-dialog-actions">
          {step === "complete" ? null : (
            <>
              <Button type="button" variant="ghost" onClick={closeDialog}>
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
                    onClick={() => goToStep("provider")}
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
                    onClick={() => goToStep("model")}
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
      </AnimatedDialogPanel>
    </AnimatedDialogRoot>,
    document.body,
  );
}

function ApiKeyField(props: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
  readonly saved: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="models-api-key-field">
      <TextField
        id="setup-api-key"
        label="API key"
        type={revealed ? "text" : "password"}
        required
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder="Paste your API key"
        autoComplete="off"
        spellCheck={false}
        error={props.error}
        disabled={props.saved && props.value.length === 0}
      />
      <button
        type="button"
        className="button button-secondary models-api-key-reveal"
        onClick={() => setRevealed((current) => !current)}
        disabled={props.value.length === 0}
      >
        {revealed ? "Hide" : "Show"}
      </button>
      {props.saved && props.value.length === 0 ? (
        <p className="muted" role="status">
          API key saved. You can retry the connection update without entering it
          again.
        </p>
      ) : null}
    </div>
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
  readonly allowExistingConnection: boolean;
  readonly authMethod: "api_key" | "external_secret";
  readonly onAuthMethodChange: (value: "api_key" | "external_secret") => void;
  readonly apiKey: string;
  readonly onApiKeyChange: (value: string) => void;
  readonly apiKeyError?: string;
  readonly credentialSaved: boolean;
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

      {props.allowExistingConnection && hasExisting ? (
        <ProviderAccessOptions
          name="connection-mode"
          useExistingConnection={props.useExistingConnection}
          disabled={!props.canWrite}
          onUseExistingChange={props.onUseExistingChange}
        />
      ) : null}

      {props.allowExistingConnection &&
      props.useExistingConnection &&
      hasExisting ? (
        <div className="filters models-v2-filters models-provider-existing-stack">
          <ExistingConnectionField
            id="setup-existing-connection"
            value={props.existingConnectionId}
            connections={props.connections}
            versionLabel={
              props.existingVersionOptions.find(
                (option) => option.id === props.existingConnectionVersionId,
              )?.label
            }
            onChange={props.onExistingConnectionIdChange}
          />
          <p className="muted" role="status">
            OSVA uses the latest usable configuration for this connection.
          </p>
          <AdvancedSettingsDisclosure>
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
          </AdvancedSettingsDisclosure>
          {props.existingConnectionId.length > 0 &&
          props.existingVersionOptions.length === 0 ? (
            <p className="muted" role="status">
              This connection has no configuration yet. Complete it from AI
              providers or switch to a new connection.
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
          {props.authMethod === "api_key" ? (
            <>
              <ApiKeyField
                value={props.apiKey}
                onChange={props.onApiKeyChange}
                error={props.apiKeyError}
                saved={props.credentialSaved}
              />
              {props.providerMeta !== undefined ? (
                <p className="muted">
                  <a
                    href={props.providerMeta.apiKeyUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Get an API key
                  </a>
                </p>
              ) : null}
              <p className="models-setup-credential-help muted">
                OSVA encrypts this key for your workspace. It is not shown again
                after you save it.
              </p>
            </>
          ) : null}
          <AdvancedSettingsDisclosure>
            <fieldset className="models-setup-mode-fieldset">
              <legend className="models-setup-fieldset-legend">
                Authentication
              </legend>
              <label className="models-setup-radio">
                <input
                  type="radio"
                  name="auth-method"
                  checked={props.authMethod === "api_key"}
                  onChange={() => props.onAuthMethodChange("api_key")}
                />
                API key
              </label>
              <label className="models-setup-radio">
                <input
                  type="radio"
                  name="auth-method"
                  checked={props.authMethod === "external_secret"}
                  onChange={() => props.onAuthMethodChange("external_secret")}
                />
                External secret reference
              </label>
            </fieldset>
            {props.authMethod === "external_secret" ? (
              <>
                <TextField
                  id="setup-credential-ref"
                  label="External secret reference"
                  hint="Use this option if your OSVA administrator has already configured a secret for this workspace."
                  value={props.credentialRef}
                  onChange={(event) =>
                    props.onCredentialRefChange(event.target.value)
                  }
                  autoComplete="off"
                />
              </>
            ) : null}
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
          </AdvancedSettingsDisclosure>
        </>
      )}
    </div>
  );
}

function ProviderGrid(props: {
  readonly provider: ModelProviderId;
  readonly onProviderChange: (value: ModelProviderId) => void;
}) {
  const groupName = "model-setup-provider";
  return (
    <div
      className="models-setup-provider-grid"
      role="radiogroup"
      aria-label="AI provider"
    >
      {MODEL_PROVIDER_OPTIONS.map((option) => {
        const selected = props.provider === option.id;
        return (
          <label
            key={option.id}
            className={`models-setup-provider-card${selected ? " is-selected" : ""}`}
          >
            <input
              type="radio"
              className="models-setup-provider-card-radio"
              name={groupName}
              value={option.id}
              checked={selected}
              onChange={() => props.onProviderChange(option.id)}
            />
            <ProviderLogo
              provider={option.id}
              size="sm"
              className="models-setup-provider-card-icon"
            />
            <span className="models-setup-provider-card-copy">
              <span className="models-setup-provider-card-label">
                {option.label}
              </span>
              <span className="muted models-setup-provider-card-desc">
                {option.description}
              </span>
            </span>
            <span
              className="models-setup-provider-card-marker"
              aria-hidden="true"
            >
              {selected ? (
                <CircleCheck
                  size={20}
                  strokeWidth={1.85}
                  className="models-setup-provider-card-check"
                />
              ) : (
                <Circle size={20} strokeWidth={1.85} className="muted" />
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function ModelStep(props: {
  readonly providerLabel: string;
  readonly providerId: string;
  readonly connectionName: string;
  readonly profileName: string;
  readonly onProfileNameChange: (value: string) => void;
  readonly profileKey: string;
  readonly onProfileKeyChange: (value: string) => void;
  readonly modelId: string;
  readonly onModelIdChange: (value: string) => void;
  readonly providerMeta: ReturnType<typeof providerOptionForId>;
  readonly catalogModels: readonly {
    readonly id: string;
    readonly displayName?: string;
    readonly capabilities?: readonly string[];
  }[];
  readonly catalogLoading: boolean;
  readonly catalogGuidance?: OperatorGuidance;
  readonly catalogTruncated: boolean;
  readonly onRefreshCatalog: () => void;
  readonly onOperatorAction: (action: ModelProviderOperatorActionId) => void;
}) {
  return (
    <div className="stack">
      <p className="muted models-setup-context" role="status">
        Provider: <strong>{props.providerLabel}</strong> · Connection:{" "}
        <strong>{props.connectionName}</strong>
      </p>
      <p className="muted">
        A provider connection gives OSVA access to an AI account. This step
        selects one model from that account. One connection can support several
        models, such as a customer support model and a research model.
      </p>
      <TextField
        id="setup-profile-name"
        label="Model name"
        hint="A recognizable name for agents, e.g. Customer support model."
        required
        value={props.profileName}
        onChange={(event) => props.onProfileNameChange(event.target.value)}
        placeholder="Customer support model"
      />
      <ProviderModelCombobox
        provider={props.providerId}
        models={props.catalogModels}
        value={props.modelId}
        onChange={props.onModelIdChange}
        loading={props.catalogLoading}
        error={
          props.catalogGuidance !== undefined
            ? `${props.catalogGuidance.title}. ${props.catalogGuidance.explanation}`
            : undefined
        }
        truncated={props.catalogTruncated}
        refreshing={props.catalogLoading}
        onRefresh={props.onRefreshCatalog}
      />
      {props.catalogGuidance !== undefined ? (
        <OperatorGuidancePanel
          guidance={props.catalogGuidance}
          testId="model-setup-catalog-error"
          onOperatorAction={props.onOperatorAction}
        />
      ) : null}
      <AdvancedSettingsDisclosure>
        <TextField
          id="setup-model-id"
          label="Model identifier"
          hint="Use this if the catalog is unavailable or the gateway does not list models."
          value={props.modelId}
          onChange={(event) => props.onModelIdChange(event.target.value)}
          placeholder={props.providerMeta?.modelExample}
        />
        <TextField
          id="setup-profile-key"
          label="Identifier"
          hint="Unique name for this model configuration in the workspace."
          value={props.profileKey}
          onChange={(event) => props.onProfileKeyChange(event.target.value)}
        />
      </AdvancedSettingsDisclosure>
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
  readonly onOperatorAction: (action: ModelProviderOperatorActionId) => void;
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
      <ConnectivityResultPanel
        outcome={props.testOutcome}
        testPending={props.testPending}
        testId="model-setup-test-guidance"
        guidance={
          props.testOutcome === "failed" || props.testOutcome === "passed"
            ? props.testGuidance
            : undefined
        }
        onOperatorAction={props.onOperatorAction}
      />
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
  readonly savedConnectionId: string | undefined;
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
          ? "You can add a model that uses this connection, or return to AI providers."
          : "Agents can use this model configuration."}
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
          <Link
            className="button button-primary"
            to={`/models?connection=${encodeURIComponent(props.savedConnectionId ?? "")}`}
          >
            Add a model
          </Link>
        )}
        <Link
          className="button button-secondary"
          to={
            props.mode === "connection_only" ? "/models/connections" : "/models"
          }
        >
          {props.mode === "connection_only"
            ? "Return to AI providers"
            : "Return to Models"}
        </Link>
      </div>
    </div>
  );
}
