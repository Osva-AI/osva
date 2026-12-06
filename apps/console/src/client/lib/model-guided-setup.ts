import type {
  ModelProfileVersionResource,
  ModelProviderConnectionResource,
  ModelProviderConnectionVersionResource,
} from "../hooks/use-models";

export type ModelSetupStepId = "provider" | "model" | "test" | "complete";

export const MODEL_SETUP_STEPS: ReadonlyArray<{
  readonly id: ModelSetupStepId;
  readonly title: string;
  readonly summary: string;
}> = [
  {
    id: "provider",
    title: "Provider",
    summary: "Connect an AI account or choose one you already saved.",
  },
  {
    id: "model",
    title: "Model",
    summary: "Select an AI model and name this configuration.",
  },
  {
    id: "test",
    title: "Test",
    summary: "Optionally verify connectivity with a small inference request.",
  },
  {
    id: "complete",
    title: "Finish",
    summary: "Review what was saved and continue building.",
  },
];

export type ModelProviderId = "OPENAI" | "ANTHROPIC" | "GOOGLE_GEMINI";

export interface ModelProviderOption {
  readonly id: ModelProviderId;
  readonly label: string;
  readonly description: string;
  readonly modelExample: string;
  readonly modelHint: string;
  readonly docsUrl: string;
  readonly apiKeyUrl: string;
  readonly credentialPlaceholder: string;
}

export const MODEL_PROVIDER_OPTIONS: ReadonlyArray<ModelProviderOption> = [
  {
    id: "OPENAI",
    label: "OpenAI",
    description: "GPT models",
    modelExample: "gpt-4o",
    modelHint:
      "Use the model id from your OpenAI project or compatible gateway.",
    docsUrl: "https://platform.openai.com/docs/models",
    apiKeyUrl: "https://platform.openai.com/api-keys",
    credentialPlaceholder: "OPENAI_API_KEY",
  },
  {
    id: "ANTHROPIC",
    label: "Anthropic",
    description: "Claude models",
    modelExample: "claude-sonnet-4-20250514",
    modelHint: "Copy the model id from the Anthropic console or API docs.",
    docsUrl: "https://platform.claude.com/docs/en/about-claude/models",
    apiKeyUrl: "https://platform.claude.com/settings/keys",
    credentialPlaceholder: "ANTHROPIC_API_KEY",
  },
  {
    id: "GOOGLE_GEMINI",
    label: "Google Gemini",
    description: "Gemini models",
    modelExample: "gemini-2.0-flash",
    modelHint: "Use the model id shown in Google AI Studio or the Gemini API.",
    docsUrl: "https://ai.google.dev/gemini-api/docs/models",
    apiKeyUrl: "https://aistudio.google.com/apikey",
    credentialPlaceholder: "GOOGLE_GEMINI_API_KEY",
  },
];

export function slugModelResourceKeyFromName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug.length > 0 ? slug : "model-resource";
}

export function dedupeResourceKey(
  baseKey: string,
  takenKeys: ReadonlySet<string>,
): string {
  if (!takenKeys.has(baseKey)) {
    return baseKey;
  }
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${baseKey}-${String(index)}`.slice(0, 64);
    if (!takenKeys.has(candidate)) {
      return candidate;
    }
  }
  return `${baseKey.slice(0, 58)}-${Date.now().toString(36)}`;
}

export type ModelConfigurationStatus =
  "incomplete" | "connection_required" | "configured";

export type ModelConnectivityDisplayStatus =
  "not_verified" | "test_passed" | "test_failed";

export function describeModelConfigurationStatus(
  status: ModelConfigurationStatus,
): string {
  switch (status) {
    case "incomplete":
    case "connection_required":
      return "Setup incomplete";
    case "configured":
      return "Configured";
    default:
      return status;
  }
}

export function describeModelConnectivityStatus(
  status: ModelConnectivityDisplayStatus,
): string {
  switch (status) {
    case "not_verified":
      return "Not verified";
    case "test_passed":
      return "Test passed";
    case "test_failed":
      return "Test failed";
    default:
      return status;
  }
}

export function describeConnectionVerificationKind(
  kind: "ACCOUNT" | "INFERENCE",
): string {
  return kind === "ACCOUNT" ? "Catalog access" : "Model inference";
}

export function resolveConnectionVerificationDisplayStatus(verification?: {
  readonly outcome: "TESTING" | "READY" | "FAILED";
  readonly credentialUsable?: boolean;
}): ModelConnectivityDisplayStatus {
  if (verification === undefined) {
    return "not_verified";
  }
  if (verification.credentialUsable === false) {
    return "test_failed";
  }
  if (verification.outcome === "READY") {
    return "test_passed";
  }
  if (verification.outcome === "FAILED") {
    return "test_failed";
  }
  return "not_verified";
}

export function describeProfileListActionLabel(
  status: ModelConfigurationStatus,
): "Complete setup" | "Manage" {
  if (status === "configured") {
    return "Manage";
  }
  return "Complete setup";
}

export function describeIncompleteProfilePrompt(profileName: string): string {
  return `Finish setting up ${profileName} before using it in your agents.`;
}

export function describeConnectionListActionLabel(
  status: ConnectionConfigurationStatus,
): "Complete setup" | "Manage" {
  if (status === "configured") {
    return "Manage";
  }
  return "Complete setup";
}

export function formatModelListVersionLabel(input: {
  readonly versionNumber?: number;
  readonly versionCount: number;
}): string {
  if (input.versionNumber === undefined || input.versionCount === 0) {
    return "Not saved yet";
  }
  if (input.versionCount <= 1) {
    return `Version ${String(input.versionNumber)}`;
  }
  return `Version ${String(input.versionNumber)} · ${String(input.versionCount)} saved`;
}

export function formatConnectionListVersionLabel(input: {
  readonly latestVersion?: number;
  readonly versionCount: number;
}): string {
  if (input.versionCount === 0 || input.latestVersion === undefined) {
    return "Not saved yet";
  }
  if (input.versionCount <= 1) {
    return `Version ${String(input.latestVersion)}`;
  }
  return `Version ${String(input.latestVersion)} · ${String(input.versionCount)} saved`;
}

export interface ModelSetupResumeState {
  readonly connectionId?: string;
  readonly connectionVersionId?: string;
  readonly profileId?: string;
  readonly profileVersionId?: string;
  readonly initialStep?: ModelSetupStepId;
}

export function buildSetupResumeState(
  action: ModelsWorkspacePrimaryAction,
): ModelSetupResumeState | undefined {
  switch (action.kind) {
    case "complete_connection":
      return {
        connectionId: action.connectionId,
        initialStep: "provider",
      };
    case "complete_profile":
    case "configure_binding":
      return {
        profileId: action.profileId,
        initialStep: "model",
      };
    default:
      return undefined;
  }
}

export function buildProfileSetupResumeState(
  profileId: string,
  status: ModelConfigurationStatus,
): ModelSetupResumeState {
  return {
    profileId,
    initialStep: "model",
    ...(status === "connection_required" ? {} : {}),
  };
}

export function buildConnectionSetupResumeState(
  connectionId: string,
): ModelSetupResumeState {
  return {
    connectionId,
    initialStep: "provider",
  };
}

export function describePartialWorkspaceMessage(
  action: ModelsWorkspacePrimaryAction,
): string {
  switch (action.kind) {
    case "complete_connection":
      return "Finish provider setup by saving credentials or endpoint settings so models can reach this service.";
    case "complete_profile":
      return "Add a model and provider connection so agents can use this profile.";
    case "configure_binding":
      return "Choose which provider connection this model should use.";
    case "connect_provider":
      return "Connect an AI provider first, then choose a model for your agents.";
    default:
      return "Finish the remaining setup steps to make models available.";
  }
}

export function resolveLatestProfileVersion(
  versions: readonly ModelProfileVersionResource[],
): ModelProfileVersionResource | undefined {
  if (versions.length === 0) {
    return undefined;
  }
  return versions.reduce((latest, current) =>
    current.version > latest.version ? current : latest,
  );
}

export function resolveProfileConfigurationStatus(
  versions: readonly ModelProfileVersionResource[],
): ModelConfigurationStatus {
  const latest = resolveLatestProfileVersion(versions);
  if (latest === undefined) {
    return "incomplete";
  }
  const binding = latest.modelProviderConnectionVersionId?.trim() ?? "";
  if (binding.length === 0) {
    return "connection_required";
  }
  return "configured";
}

export type ConnectionConfigurationStatus =
  "no_version" | "configured" | "credential_missing";

export function resolveConnectionConfigurationStatus(
  versions: readonly ModelProviderConnectionVersionResource[],
): ConnectionConfigurationStatus {
  if (versions.length === 0) {
    return "no_version";
  }
  const latest = versions.reduce((a, b) => (b.version > a.version ? b : a));
  if (latest.credential?.configured !== true) {
    return "credential_missing";
  }
  return "configured";
}

export function describeConnectionConfigurationStatus(
  status: ConnectionConfigurationStatus,
): string {
  switch (status) {
    case "no_version":
    case "credential_missing":
      return "Setup incomplete";
    case "configured":
      return "Configured";
    default:
      return status;
  }
}

export type ModelsWorkspacePrimaryAction =
  | { readonly kind: "setup_model"; readonly label: "Set up a model" }
  | {
      readonly kind: "connect_provider";
      readonly label: "Connect an AI provider";
    }
  | {
      readonly kind: "complete_connection";
      readonly label: "Complete provider setup";
      readonly connectionId: string;
    }
  | {
      readonly kind: "add_model";
      readonly label: "Add a model";
    }
  | {
      readonly kind: "complete_profile";
      readonly label: "Complete model setup";
      readonly profileId: string;
    }
  | {
      readonly kind: "configure_binding";
      readonly label: string;
      readonly profileId: string;
    };

export interface ModelAttentionItem {
  readonly kind:
    "complete_profile" | "configure_binding" | "complete_connection";
  readonly resourceId: string;
  readonly resourceName: string;
}

export function listModelsNeedingAttention(input: {
  readonly connections: readonly ModelProviderConnectionResource[];
  readonly connectionVersionsById: ReadonlyMap<
    string,
    readonly ModelProviderConnectionVersionResource[]
  >;
  readonly profiles: readonly { readonly id: string; readonly name: string }[];
  readonly profileVersions: ReadonlyArray<{
    readonly profileId: string;
    readonly versions: readonly ModelProfileVersionResource[];
  }>;
}): readonly ModelAttentionItem[] {
  const items: ModelAttentionItem[] = [];
  for (const connection of input.connections) {
    const versions = input.connectionVersionsById.get(connection.id) ?? [];
    if (versions.length === 0) {
      items.push({
        kind: "complete_connection",
        resourceId: connection.id,
        resourceName: connection.name,
      });
    }
  }
  for (const profile of input.profiles) {
    const entry = input.profileVersions.find((p) => p.profileId === profile.id);
    const versions = entry?.versions ?? [];
    if (versions.length === 0) {
      items.push({
        kind: "complete_profile",
        resourceId: profile.id,
        resourceName: profile.name,
      });
      continue;
    }
    const status = resolveProfileConfigurationStatus(versions);
    if (status === "connection_required") {
      items.push({
        kind: "configure_binding",
        resourceId: profile.id,
        resourceName: profile.name,
      });
    }
  }
  return items;
}

export function deriveModelsWorkspacePrimaryAction(input: {
  readonly connections: readonly ModelProviderConnectionResource[];
  readonly connectionVersionsById: ReadonlyMap<
    string,
    readonly ModelProviderConnectionVersionResource[]
  >;
  readonly profiles: readonly { readonly id: string; readonly name: string }[];
  readonly profileVersions: ReadonlyArray<{
    readonly profileId: string;
    readonly versions: readonly ModelProfileVersionResource[];
  }>;
}): ModelsWorkspacePrimaryAction {
  if (input.connections.length === 0) {
    return { kind: "setup_model", label: "Set up a model" };
  }

  const connectionWithoutVersion = input.connections.find(
    (connection) =>
      (input.connectionVersionsById.get(connection.id) ?? []).length === 0,
  );
  if (connectionWithoutVersion !== undefined) {
    return {
      kind: "complete_connection",
      label: "Complete provider setup",
      connectionId: connectionWithoutVersion.id,
    };
  }

  const profilesWithVersions = input.profileVersions;
  if (input.profiles.length === 0) {
    return { kind: "add_model", label: "Add a model" };
  }

  const profileWithoutVersion = input.profiles.find((profile) => {
    const entry = profilesWithVersions.find((p) => p.profileId === profile.id);
    return (entry?.versions.length ?? 0) === 0;
  });
  if (profileWithoutVersion !== undefined) {
    return {
      kind: "complete_profile",
      label: "Complete model setup",
      profileId: profileWithoutVersion.id,
    };
  }

  const profileNeedsBinding = profilesWithVersions.find((entry) => {
    const status = resolveProfileConfigurationStatus(entry.versions);
    return status === "connection_required";
  });
  if (profileNeedsBinding !== undefined) {
    const profile = input.profiles.find(
      (entry) => entry.id === profileNeedsBinding.profileId,
    );
    return {
      kind: "configure_binding",
      label:
        profile === undefined
          ? "Complete model setup"
          : `Complete setup for ${profile.name}`,
      profileId: profileNeedsBinding.profileId,
    };
  }

  return { kind: "add_model", label: "Add a model" };
}

export function providerOptionForId(
  provider: string,
): ModelProviderOption | undefined {
  return MODEL_PROVIDER_OPTIONS.find((option) => option.id === provider);
}

export function parseModelSetupStepId(
  value: string | null,
): ModelSetupStepId | undefined {
  if (value === "provider" || value === "model" || value === "test") {
    return value;
  }
  if (value === "complete") {
    return "complete";
  }
  return undefined;
}
