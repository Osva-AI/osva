import { useEffect, useMemo, useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";

import {
  useAppendModelProfileVersionMutation,
  useModelProviderConnectionsListQuery,
  useProviderModelCatalogQuery,
  useTestModelProviderConnectionVersionMutation,
} from "../../hooks/use-models";
import type { ModelProfileVersionResource } from "../../hooks/use-models";
import { ConsoleApiError } from "../../lib/console-api";
import {
  describeConsoleApiError,
  describeModelConnectivityResult,
} from "../../lib/operator-diagnostics";
import type { OperatorGuidance } from "../../lib/operator-diagnostics";
import { describeModelsExecuteRoleRequirement } from "../../lib/model-resource-presentation";
import { catalogDiscoveryGuidanceFromError } from "../../lib/model-provider-operator-errors";
import { OperatorGuidancePanel } from "../operator/operator-guidance";
import type { ModelProviderOperatorActionId } from "../../lib/operator-diagnostics";
import { ConnectionVersionPicker } from "./connection-version-picker";
import { ConnectivityResultPanel } from "./connectivity-result-panel";
import { ProviderModelCombobox } from "./provider-model-combobox";
import { ModelsFormDialog } from "./models-form-dialog";
import { Button } from "../ui/button";
import {
  roleCanExecuteControlPlaneActions,
  roleCanWriteControlPlaneResources,
} from "../../lib/permissions";
import { useAuthContextQuery } from "../../hooks/use-auth-context";

type DraftTestState =
  | { readonly kind: "none" }
  | {
      readonly kind: "passed" | "failed";
      readonly candidateKey: string;
      readonly checkedAt: string;
      readonly guidance?: OperatorGuidance;
    };

function buildCandidateKey(input: {
  readonly provider: string;
  readonly model: string;
  readonly connectionVersionId: string;
}): string {
  return `${input.provider}|${input.connectionVersionId.trim()}|${input.model.trim()}`;
}

export function ModelProfileUpdateDialog(props: {
  readonly open: boolean;
  readonly profileId: string;
  readonly profileName: string;
  readonly latestVersion: ModelProfileVersionResource | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly onUpdateProviderConnection?: () => void;
}) {
  const authQuery = useAuthContextQuery();
  const reduceMotion = useReducedMotion();
  const canWrite =
    authQuery.data !== undefined &&
    roleCanWriteControlPlaneResources(authQuery.data.role);
  const canExecute =
    authQuery.data !== undefined &&
    roleCanExecuteControlPlaneActions(authQuery.data.role);

  const [provider, setProvider] = useState(
    props.latestVersion?.provider ?? "OPENAI",
  );
  const [model, setModel] = useState(props.latestVersion?.model ?? "");
  const [connectionVersionId, setConnectionVersionId] = useState(
    props.latestVersion?.modelProviderConnectionVersionId ?? "",
  );
  const [connectionId, setConnectionId] = useState("");
  const [catalogRefreshNonce, setCatalogRefreshNonce] = useState(0);
  const [draftTest, setDraftTest] = useState<DraftTestState>({
    kind: "none",
  });
  const [savedVersion, setSavedVersion] = useState<
    ModelProfileVersionResource | undefined
  >();
  const [savedPersistedVerification, setSavedPersistedVerification] = useState<
    "none" | "ready" | "failed"
  >("none");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();

  const connectionsQuery = useModelProviderConnectionsListQuery();
  const appendMutation = useAppendModelProfileVersionMutation(props.profileId);
  const catalogQuery = useProviderModelCatalogQuery({
    connectionId: connectionId.length > 0 ? connectionId : undefined,
    connectionVersionId:
      connectionVersionId.length > 0 ? connectionVersionId : undefined,
    refreshNonce: catalogRefreshNonce,
    enabled:
      props.open && connectionId.length > 0 && connectionVersionId.length > 0,
  });

  const testMutation = useTestModelProviderConnectionVersionMutation(
    connectionId,
    connectionVersionId,
  );

  const candidateKey = useMemo(
    () =>
      buildCandidateKey({
        provider,
        model,
        connectionVersionId,
      }),
    [provider, model, connectionVersionId],
  );

  const matchesLatestSaved =
    props.latestVersion !== undefined &&
    buildCandidateKey({
      provider: props.latestVersion.provider,
      model: props.latestVersion.model,
      connectionVersionId:
        props.latestVersion.modelProviderConnectionVersionId ?? "",
    }) === candidateKey;

  const latestVerifiedReady =
    matchesLatestSaved &&
    props.latestVersion?.verification?.appliesToCurrentBinding === true &&
    props.latestVersion.verification.outcome === "READY";

  const draftValid =
    model.trim().length > 0 &&
    connectionVersionId.trim().length > 0 &&
    connectionId.length > 0;

  const draftTestCurrent =
    draftTest.kind !== "none" && draftTest.candidateKey === candidateKey;

  const draftPassed = draftTestCurrent && draftTest.kind === "passed";
  const draftFailed = draftTestCurrent && draftTest.kind === "failed";
  const catalogGuidance = catalogQuery.isError
    ? catalogDiscoveryGuidanceFromError(catalogQuery.error)
    : undefined;

  function handleOperatorAction(action: ModelProviderOperatorActionId): void {
    if (action === "update_api_key") {
      props.onUpdateProviderConnection?.();
      return;
    }
    if (action === "retry") {
      if (catalogQuery.isError) {
        setCatalogRefreshNonce((n) => n + 1);
        return;
      }
      void runDraftTest();
    }
  }

  useEffect(() => {
    if (!props.open || props.latestVersion === undefined) {
      return;
    }
    setProvider(props.latestVersion.provider);
    setModel(props.latestVersion.model);
    setConnectionVersionId(
      props.latestVersion.modelProviderConnectionVersionId ?? "",
    );
    setDraftTest({ kind: "none" });
    setSavedVersion(undefined);
    setSavedPersistedVerification("none");
    setStatusMessage(undefined);
  }, [props.open, props.latestVersion]);

  useEffect(() => {
    if (connectionId.length === 0) {
      return;
    }
    const connection = connectionsQuery.data?.connections.find(
      (item) => item.id === connectionId,
    );
    if (connection !== undefined) {
      setProvider(connection.provider);
    }
  }, [connectionId, connectionsQuery.data?.connections]);

  useEffect(() => {
    if (draftTest.kind !== "none" && draftTest.candidateKey !== candidateKey) {
      setDraftTest({ kind: "none" });
      setStatusMessage(undefined);
    }
  }, [candidateKey, draftTest]);

  function invalidateDraft(): void {
    setDraftTest({ kind: "none" });
    setStatusMessage(undefined);
  }

  async function runDraftTest(): Promise<void> {
    if (!draftValid || !canExecute) {
      return;
    }
    setStatusMessage(undefined);
    setDraftTest({ kind: "none" });
    try {
      const result = await testMutation.mutateAsync({ model: model.trim() });
      const guidance = describeModelConnectivityResult({
        status: result.status,
        code: result.code,
      });
      if (result.status === "READY") {
        setDraftTest({
          kind: "passed",
          candidateKey,
          checkedAt: result.checkedAt,
          guidance,
        });
        return;
      }
      setDraftTest({
        kind: "failed",
        candidateKey,
        checkedAt: result.checkedAt,
        guidance,
      });
    } catch (error: unknown) {
      setDraftTest({
        kind: "failed",
        candidateKey,
        checkedAt: new Date().toISOString(),
        guidance: describeConsoleApiError(error, "model_connectivity") ?? {
          title: "Connectivity test failed",
          explanation:
            error instanceof ConsoleApiError
              ? error.message
              : error instanceof Error
                ? error.message
                : "Unexpected error.",
          nextSteps: ["Review the model and provider connection, then retest."],
          severity: "error",
          recoverable: true,
        },
      });
    }
  }

  async function saveConfiguration(): Promise<void> {
    if (!canWrite || !draftValid) {
      return;
    }
    setStatusMessage(undefined);
    setSavedPersistedVerification("none");
    try {
      const created =
        matchesLatestSaved && props.latestVersion !== undefined
          ? props.latestVersion
          : await appendMutation.mutateAsync({
              provider,
              model: model.trim(),
              modelProviderConnectionVersionId: connectionVersionId.trim(),
            });
      if (!matchesLatestSaved) {
        props.onSaved();
      }
      let persistedReady = false;
      if (draftPassed && canExecute) {
        const persisted = await testMutation.mutateAsync({
          modelProfileVersionId: created.id,
        });
        props.onSaved();
        persistedReady = persisted.status === "READY";
        setSavedPersistedVerification(persistedReady ? "ready" : "failed");
        if (!persistedReady) {
          const guidance = describeModelConnectivityResult({
            status: persisted.status,
            code: persisted.code,
          });
          setSavedVersion(created);
          setStatusMessage(
            `Saved configuration version ${String(created.version)}, but connectivity verification did not succeed.`,
          );
          setDraftTest({
            kind: "failed",
            candidateKey,
            checkedAt: persisted.checkedAt,
            guidance,
          });
          return;
        }
      }
      setSavedVersion(created);
      setStatusMessage(
        `Saved configuration version ${String(created.version)}.${
          persistedReady
            ? " Connectivity verified for this version."
            : " Run a connectivity test when you are ready."
        }`,
      );
    } catch (error: unknown) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "OSVA could not save this configuration.",
      );
    }
  }

  async function saveWithoutTesting(): Promise<void> {
    if (!canWrite || !draftValid) {
      return;
    }
    setStatusMessage(undefined);
    setSavedPersistedVerification("none");
    try {
      const created =
        matchesLatestSaved && props.latestVersion !== undefined
          ? props.latestVersion
          : await appendMutation.mutateAsync({
              provider,
              model: model.trim(),
              modelProviderConnectionVersionId: connectionVersionId.trim(),
            });
      if (!matchesLatestSaved) {
        props.onSaved();
      }
      setSavedVersion(created);
      setSavedPersistedVerification("none");
      setStatusMessage(
        `Saved configuration version ${String(created.version)} without verification.`,
      );
    } catch (error: unknown) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "OSVA could not save this configuration.",
      );
    }
  }

  const panelOutcome = testMutation.isPending
    ? "testing"
    : savedVersion !== undefined
      ? savedPersistedVerification === "ready"
        ? "passed"
        : savedPersistedVerification === "failed"
          ? "failed"
          : "not_tested"
      : latestVerifiedReady && matchesLatestSaved
        ? "passed"
        : draftPassed
          ? "passed"
          : draftFailed
            ? "failed"
            : "not_tested";

  const panelGuidance =
    draftTestCurrent && draftTest.guidance !== undefined
      ? draftTest.guidance
      : undefined;

  const primaryLabel = ((): string => {
    if (
      savedVersion !== undefined ||
      (latestVerifiedReady && matchesLatestSaved)
    ) {
      return "Done";
    }
    if (testMutation.isPending) {
      return "Testing…";
    }
    if (draftPassed) {
      return "Save configuration";
    }
    if (draftFailed) {
      return "Retest";
    }
    return "Test connection";
  })();

  const primaryDisabled =
    !canWrite ||
    !draftValid ||
    testMutation.isPending ||
    appendMutation.isPending ||
    (primaryLabel === "Test connection" && !canExecute);

  function onPrimary(): void {
    if (primaryLabel === "Done") {
      props.onClose();
      return;
    }
    if (primaryLabel === "Save configuration") {
      void saveConfiguration();
      return;
    }
    if (primaryLabel === "Retest" || primaryLabel === "Test connection") {
      void runDraftTest();
    }
  }

  if (!props.open) {
    return null;
  }

  return (
    <ModelsFormDialog
      open
      title={`Update ${props.profileName}`}
      description="Test your draft against the exact provider connection and model id. Saving creates an immutable configuration version."
      onClose={props.onClose}
      testId="models-profile-update-dialog"
      footer={
        <div className="models-form-dialog-footer-actions">
          <Button type="button" variant="secondary" onClick={props.onClose}>
            Cancel
          </Button>
          {canWrite && savedVersion === undefined && !latestVerifiedReady ? (
            <Button
              type="button"
              variant="secondary"
              loading={appendMutation.isPending}
              disabled={!draftValid || testMutation.isPending}
              onClick={() => void saveWithoutTesting()}
            >
              Save without testing
            </Button>
          ) : null}
          {canWrite ? (
            <Button
              type="button"
              variant="primary"
              loading={
                testMutation.isPending ||
                (primaryLabel === "Save configuration" &&
                  appendMutation.isPending)
              }
              disabled={primaryDisabled}
              onClick={onPrimary}
            >
              {primaryLabel}
            </Button>
          ) : null}
        </div>
      }
    >
      <LayoutGroup>
        <motion.div
          layout={reduceMotion ? false : "position"}
          className="models-form-dialog-section"
        >
          <ConnectionVersionPicker
            value={connectionVersionId}
            onConnectionIdChange={setConnectionId}
            onChange={(next) => {
              setConnectionVersionId(next);
              invalidateDraft();
            }}
          />
        </motion.div>
        {connectionVersionId.length > 0 ? (
          <motion.div
            layout={reduceMotion ? false : "position"}
            className="models-form-dialog-section"
          >
            <ProviderModelCombobox
              provider={provider}
              models={catalogQuery.data?.models ?? []}
              value={model}
              onChange={(next) => {
                setModel(next);
                invalidateDraft();
              }}
              loading={catalogQuery.isPending}
              error={
                catalogGuidance !== undefined
                  ? `${catalogGuidance.title}. ${catalogGuidance.explanation}`
                  : undefined
              }
              onRefresh={() => setCatalogRefreshNonce((n) => n + 1)}
              refreshing={catalogQuery.isFetching}
              truncated={catalogQuery.data?.truncated === true}
            />
            {catalogGuidance !== undefined ? (
              <OperatorGuidancePanel
                guidance={catalogGuidance}
                testId="model-update-catalog-error"
                onOperatorAction={handleOperatorAction}
              />
            ) : null}
          </motion.div>
        ) : null}
        {(draftTestCurrent ||
          testMutation.isPending ||
          savedVersion !== undefined) && (
          <motion.div
            layout={reduceMotion ? false : "position"}
            className="models-form-dialog-section"
          >
            <ConnectivityResultPanel
              outcome={panelOutcome}
              testPending={testMutation.isPending}
              guidance={panelGuidance}
              testId="model-update-test"
              onOperatorAction={handleOperatorAction}
            />
          </motion.div>
        )}
      </LayoutGroup>
      {!canExecute && draftValid ? (
        <p className="muted">{describeModelsExecuteRoleRequirement()}</p>
      ) : null}
      {statusMessage !== undefined ? (
        <p className="models-v2-success" role="status">
          {statusMessage}
        </p>
      ) : null}
    </ModelsFormDialog>
  );
}
