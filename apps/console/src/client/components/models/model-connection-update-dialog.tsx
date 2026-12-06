import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";

import {
  useAppendModelProviderConnectionVersionMutation,
  useModelProviderConnectionVersionsQuery,
} from "../../hooks/use-models";
import type { ModelProviderConnectionVersionResource } from "../../hooks/use-models";
import { ConsoleApiError, workspaceMutationFetch } from "../../lib/console-api";
import { useWorkspaceQueryScope } from "../../hooks/use-workspace-query-scope";
import {
  formatConnectionCredentialStatus,
  formatConnectionEndpointSummary,
} from "../../lib/model-resource-presentation";
import { AdvancedSettingsDisclosure } from "./advanced-settings-disclosure";
import { ModelsFormDialog } from "./models-form-dialog";
import { Button } from "../ui/button";
import { TextField } from "../ui/field";

export function endpointForAppend(input: {
  readonly latestVersion: ModelProviderConnectionVersionResource | undefined;
  readonly baseUrlInput: string;
  readonly allowPrivateInput: boolean;
}):
  | {
      readonly baseUrl: string;
      readonly allowPrivateNetworks: boolean;
      readonly authorizeCredentialUse: boolean;
    }
  | undefined {
  const edited = input.baseUrlInput.trim();
  if (edited.length > 0) {
    return {
      baseUrl: edited,
      allowPrivateNetworks: input.allowPrivateInput,
      authorizeCredentialUse: true,
    };
  }
  const existing = input.latestVersion?.endpoint?.baseUrl?.trim();
  if (existing === undefined || existing.length === 0) {
    return undefined;
  }
  return {
    baseUrl: existing,
    allowPrivateNetworks:
      input.latestVersion?.endpoint?.allowPrivateNetworks ?? false,
    authorizeCredentialUse: true,
  };
}

export function ModelConnectionUpdateDialog(props: {
  readonly open: boolean;
  readonly connectionId: string;
  readonly connectionName: string;
  readonly provider: string;
  readonly latestVersion: ModelProviderConnectionVersionResource | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly focusApiKey?: boolean;
}) {
  const workspaceId = useWorkspaceQueryScope();
  const reduceMotion = useReducedMotion();
  const keyInputRef = useRef<HTMLInputElement>(null);
  const appendMutation = useAppendModelProviderConnectionVersionMutation(
    props.connectionId,
  );
  const versionsQuery = useModelProviderConnectionVersionsQuery(
    props.connectionId,
  );

  const [authMode, setAuthMode] = useState<"managed" | "environment">(
    "managed",
  );
  const [replacementKey, setReplacementKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [credentialKey, setCredentialKey] = useState("");
  const [message, setMessage] = useState<string | undefined>();
  const rotationAttemptRef = useRef(crypto.randomUUID());
  const savedRotationRef = useRef<
    | { readonly credentialId: string; readonly credentialVersionId: string }
    | undefined
  >(undefined);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    setReplacementKey("");
    setCredentialKey("");
    setBaseUrl("");
    setAllowPrivate(
      props.latestVersion?.endpoint?.allowPrivateNetworks === true,
    );
    setMessage(undefined);
    setShowKey(false);
    savedRotationRef.current = undefined;
    rotationAttemptRef.current = crypto.randomUUID();
    const managed = props.latestVersion?.credential?.source === "managed";
    setAuthMode(managed ? "managed" : "environment");
    if (props.focusApiKey) {
      requestAnimationFrame(() => keyInputRef.current?.focus());
    }
  }, [
    props.focusApiKey,
    props.latestVersion?.credential?.source,
    props.latestVersion?.endpoint?.allowPrivateNetworks,
    props.open,
  ]);

  async function save(): Promise<void> {
    setMessage(undefined);
    const appendEndpoint = endpointForAppend({
      latestVersion: props.latestVersion,
      baseUrlInput: baseUrl,
      allowPrivateInput: allowPrivate,
    });
    const approvedEndpoint = appendEndpoint?.baseUrl;
    let credentialRef:
      | {
          readonly key: string;
          readonly source?: "managed";
          readonly credentialId?: string;
          readonly credentialVersionId?: string;
        }
      | undefined;

    if (authMode === "managed") {
      if (replacementKey.trim().length > 0 || savedRotationRef.current) {
        if (savedRotationRef.current === undefined) {
          const versions = versionsQuery.data?.versions ?? [];
          const latest = versions.reduce<(typeof versions)[number] | undefined>(
            (best, version) =>
              best === undefined || version.version > best.version
                ? version
                : best,
            undefined,
          );
          const existingCredentialId = latest?.credential?.credentialId;
          const created =
            existingCredentialId !== undefined
              ? await workspaceMutationFetch<{
                  readonly credential: { readonly id: string };
                  readonly version: { readonly id: string };
                }>(
                  `/api/v1/managed-credentials/${encodeURIComponent(existingCredentialId)}/versions`,
                  {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      secret: replacementKey.trim(),
                      idempotencyKey: rotationAttemptRef.current,
                      ...(approvedEndpoint !== undefined &&
                      approvedEndpoint.length > 0
                        ? {
                            allowsCustomEndpoints: true,
                            approvedCustomEndpoint: approvedEndpoint,
                          }
                        : {}),
                    }),
                  },
                  { workspaceId },
                )
              : await workspaceMutationFetch<{
                  readonly credential: { readonly id: string };
                  readonly version: { readonly id: string };
                }>(
                  "/api/v1/managed-credentials",
                  {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      name: `${props.connectionName} API key`,
                      purpose: "PROVIDER_API_KEY",
                      provider: props.provider,
                      secret: replacementKey.trim(),
                      idempotencyKey: rotationAttemptRef.current,
                      ...(approvedEndpoint !== undefined &&
                      approvedEndpoint.length > 0
                        ? {
                            allowsCustomEndpoints: true,
                            approvedCustomEndpoint: approvedEndpoint,
                          }
                        : {}),
                    }),
                  },
                  { workspaceId },
                );
          savedRotationRef.current = {
            credentialId: created.credential.id,
            credentialVersionId: created.version.id,
          };
          setReplacementKey("");
        }
        const attached = savedRotationRef.current;
        credentialRef = {
          key: "managed",
          source: "managed",
          credentialId: attached.credentialId,
          credentialVersionId: attached.credentialVersionId,
        };
      }
    } else if (credentialKey.trim().length > 0) {
      credentialRef = { key: credentialKey.trim() };
    }

    const created = await appendMutation.mutateAsync({
      ...(appendEndpoint !== undefined ? { endpoint: appendEndpoint } : {}),
      ...(credentialRef !== undefined ? { credentialRef } : {}),
    });
    setMessage(
      `Saved configuration version ${String(created.version)}. Existing agents keep their previous bindings until updated.`,
    );
    savedRotationRef.current = undefined;
    rotationAttemptRef.current = crypto.randomUUID();
    props.onSaved();
    props.onClose();
  }

  if (!props.open) {
    return null;
  }

  const credentialSummary =
    props.latestVersion !== undefined
      ? formatConnectionCredentialStatus(props.latestVersion)
      : "Not set";

  return (
    <ModelsFormDialog
      open
      title="Update connection"
      description="Saving creates a new immutable configuration version."
      onClose={props.onClose}
      testId="models-connection-update-dialog"
      footer={
        <div className="models-form-dialog-footer-actions">
          <Button type="button" variant="secondary" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={appendMutation.isPending}
            onClick={() =>
              void save().catch((error: unknown) => {
                const text =
                  error instanceof ConsoleApiError && error.status === 503
                    ? "Secure credential storage is not available. Contact your OSVA administrator."
                    : error instanceof Error
                      ? error.message
                      : "OSVA could not save this connection.";
                setMessage(text);
              })
            }
          >
            Save new version
          </Button>
        </div>
      }
    >
      <LayoutGroup>
        <motion.div
          layout={reduceMotion ? false : "position"}
          className="models-form-dialog-section models-connection-auth-summary"
        >
          <p className="models-form-field-label">Authentication</p>
          <p className="models-connection-auth-value">{credentialSummary}</p>
          <p className="muted models-form-helper">
            API endpoint:{" "}
            <span className="mono">
              {formatConnectionEndpointSummary(props.latestVersion ?? {})}
            </span>
          </p>
        </motion.div>
        <motion.div
          layout={reduceMotion ? false : "position"}
          className="models-form-dialog-section"
        >
          <label className="models-form-field" htmlFor="connection-api-key">
            <span className="models-form-field-label">API key</span>
            <span className="models-form-key-row">
              <input
                ref={keyInputRef}
                id="connection-api-key"
                className="ui-control models-form-key-input"
                type={showKey ? "text" : "password"}
                value={replacementKey}
                onChange={(event) => setReplacementKey(event.target.value)}
                placeholder="Paste a new API key"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="models-form-key-toggle"
                aria-label={showKey ? "Hide API key" : "Show API key"}
                onClick={() => setShowKey((current) => !current)}
              >
                {showKey ? (
                  <EyeOff size={18} strokeWidth={1.85} aria-hidden="true" />
                ) : (
                  <Eye size={18} strokeWidth={1.85} aria-hidden="true" />
                )}
              </button>
            </span>
            <span className="muted models-form-helper">
              Leave empty to keep the current stored credential on the new
              version when permitted.
            </span>
          </label>
        </motion.div>
        <AdvancedSettingsDisclosure
          className="models-form-dialog-section"
          label="Advanced settings"
          description="Authentication mode, custom endpoint and network options"
        >
          <fieldset className="models-connection-auth-mode">
            <legend className="models-form-field-label">
              Authentication mode
            </legend>
            <label className="models-connection-auth-option">
              <input
                type="radio"
                name="connection-auth-mode"
                checked={authMode === "managed"}
                onChange={() => setAuthMode("managed")}
              />
              Managed API key (recommended)
            </label>
            <label className="models-connection-auth-option">
              <input
                type="radio"
                name="connection-auth-mode"
                checked={authMode === "environment"}
                onChange={() => setAuthMode("environment")}
              />
              External secret reference
            </label>
          </fieldset>
          {authMode === "environment" ? (
            <TextField
              id="connection-credential"
              label="External secret reference"
              optional
              hint="Environment variable name configured by your OSVA administrator."
              value={credentialKey}
              onChange={(event) => setCredentialKey(event.target.value)}
              autoComplete="off"
            />
          ) : null}
          <TextField
            id="connection-endpoint"
            label="Custom API endpoint"
            optional
            hint="OpenAI-compatible base URL. Leave empty for the provider default."
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://litellm.example.com/v1"
          />
          <label className="checkbox">
            <input
              type="checkbox"
              checked={allowPrivate}
              onChange={(event) => setAllowPrivate(event.target.checked)}
            />
            Allow private/loopback networks for this endpoint
          </label>
        </AdvancedSettingsDisclosure>
      </LayoutGroup>
      {message !== undefined ? (
        <p className="models-v2-success" role="status">
          {message}
        </p>
      ) : null}
    </ModelsFormDialog>
  );
}
