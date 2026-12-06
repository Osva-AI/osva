/**
 * Operator boundary for environment-backed SecretReferences.
 * Workspace users cannot choose arbitrary process environment names.
 */

/** Compatibility default when the operator has not set an explicit allowlist. */
export const DEFAULT_EXTERNAL_SECRET_ALLOWLIST = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_GEMINI_API_KEY",
] as const;

export const EXTERNAL_SECRET_ALLOWLIST_ENV = "OSVA_EXTERNAL_SECRET_ALLOWLIST";

/**
 * Infrastructure secrets that must never be resolved through a workspace
 * SecretReference, even if an operator allowlists the name by mistake.
 */
export const INFRASTRUCTURE_SECRET_ENV_NAMES = [
  "OSVA_DATABASE_URL",
  "OSVA_VALKEY_URL",
  "OSVA_AUTH_SECRET",
  "OSVA_CREDENTIAL_MASTER_KEY",
  "OSVA_CREDENTIAL_MASTER_KEY_FILE",
  "OSVA_CREDENTIAL_KEY_ID",
  "OSVA_RUNTIME_CAPABILITY_SECRET",
  "OSVA_ARTIFACT_S3_SECRET_ACCESS_KEY",
  "OSVA_ARTIFACT_S3_ACCESS_KEY_ID",
  "OSVA_CONSOLE_API_KEY",
  "POSTGRES_PASSWORD",
  "VALKEY_PASSWORD",
  "OTEL_EXPORTER_OTLP_HEADERS",
] as const;

const INFRASTRUCTURE_SECRET_ENV_NAME_SET = new Set<string>(
  INFRASTRUCTURE_SECRET_ENV_NAMES,
);

export function isInfrastructureSecretEnvName(name: string): boolean {
  return INFRASTRUCTURE_SECRET_ENV_NAME_SET.has(name.trim());
}

export function defaultExternalSecretAllowlist(): ReadonlySet<string> {
  return new Set(DEFAULT_EXTERNAL_SECRET_ALLOWLIST);
}

/**
 * Unset uses the documented provider-key compatibility default.
 * An empty value allowlists nothing.
 * Infrastructure names are removed even if listed.
 */
export function externalSecretAllowlistFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ReadonlySet<string> {
  const raw = env[EXTERNAL_SECRET_ALLOWLIST_ENV];
  if (raw === undefined) {
    return defaultExternalSecretAllowlist();
  }

  const names = raw
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0 && !isInfrastructureSecretEnvName(name));
  return new Set(names);
}

export function isAllowlistedExternalSecretName(
  name: string,
  allowlist: ReadonlySet<string>,
): boolean {
  const trimmed = name.trim();
  return (
    trimmed.length > 0 &&
    !isInfrastructureSecretEnvName(trimmed) &&
    allowlist.has(trimmed)
  );
}

export const EXTERNAL_SECRET_PURPOSES = {
  MODEL_PROVIDER: "MODEL_PROVIDER",
  CONNECTOR: "CONNECTOR",
  RUNTIME: "RUNTIME",
} as const;

export type ExternalSecretPurpose =
  (typeof EXTERNAL_SECRET_PURPOSES)[keyof typeof EXTERNAL_SECRET_PURPOSES];

export const EXTERNAL_SECRET_GRANTS_ENV = "OSVA_EXTERNAL_SECRET_GRANTS";
export const EXTERNAL_SECRET_LEGACY_UNSCOPED_ENV =
  "OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED";

const MODEL_PROVIDER_ENV_NAMES: Readonly<Record<string, string>> = {
  OPENAI_API_KEY: "OPENAI",
  ANTHROPIC_API_KEY: "ANTHROPIC",
  GOOGLE_GEMINI_API_KEY: "GOOGLE_GEMINI",
};

export interface ExternalSecretGrant {
  readonly workspaceId: string;
  readonly purpose: ExternalSecretPurpose;
  readonly provider: string;
  readonly envName: string;
}

export interface ExternalSecretAuthorization {
  readonly grants: readonly ExternalSecretGrant[];
  readonly legacyUnscoped: boolean;
}

/**
 * Explicit all-workspace grants used only when a Vitest process starts web or
 * worker without OSVA_EXTERNAL_SECRET_GRANTS. Production startup never applies
 * this document. Provider key names stay blocked for connector and runtime use.
 */
export const HERMETIC_VITEST_EXTERNAL_SECRET_GRANTS_JSON = JSON.stringify([
  {
    workspaceId: "*",
    purpose: EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER,
    provider: "*",
    envName: "*",
  },
  {
    workspaceId: "*",
    purpose: EXTERNAL_SECRET_PURPOSES.CONNECTOR,
    provider: "*",
    envName: "*",
  },
  {
    workspaceId: "*",
    purpose: EXTERNAL_SECRET_PURPOSES.RUNTIME,
    provider: "*",
    envName: "*",
  },
]);

export class ExternalSecretGrantConfigError extends Error {
  constructor() {
    super("OSVA_EXTERNAL_SECRET_GRANTS is invalid.");
    this.name = "ExternalSecretGrantConfigError";
  }
}

export function isModelProviderEnvironmentName(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    MODEL_PROVIDER_ENV_NAMES,
    name.trim(),
  );
}

export function modelProviderEnvironmentName(
  provider: string,
): string | undefined {
  for (const [envName, implied] of Object.entries(MODEL_PROVIDER_ENV_NAMES)) {
    if (implied === provider) {
      return envName;
    }
  }
  return undefined;
}

export function loadExternalSecretAuthorization(
  env: Readonly<Record<string, string | undefined>>,
): ExternalSecretAuthorization {
  const raw = env[EXTERNAL_SECRET_GRANTS_ENV];
  return {
    grants:
      raw === undefined || raw.trim().length === 0
        ? []
        : parseExternalSecretGrants(raw),
    legacyUnscoped: env[EXTERNAL_SECRET_LEGACY_UNSCOPED_ENV] === "true",
  };
}

export function parseExternalSecretGrants(
  raw: string,
): readonly ExternalSecretGrant[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ExternalSecretGrantConfigError();
  }
  if (!Array.isArray(parsed)) {
    throw new ExternalSecretGrantConfigError();
  }

  return parsed.map((entry) => {
    if (entry === null || typeof entry !== "object") {
      throw new ExternalSecretGrantConfigError();
    }
    const record = entry as Record<string, unknown>;
    const workspaceId = record.workspaceId;
    const purpose = record.purpose;
    const provider = record.provider;
    const envName = record.envName;
    if (
      typeof workspaceId !== "string" ||
      workspaceId.trim().length === 0 ||
      typeof provider !== "string" ||
      provider.trim().length === 0 ||
      typeof envName !== "string" ||
      envName.trim().length === 0 ||
      !isExternalSecretPurpose(purpose)
    ) {
      throw new ExternalSecretGrantConfigError();
    }
    return {
      workspaceId: workspaceId.trim(),
      purpose,
      provider: provider.trim(),
      envName: envName.trim(),
    };
  });
}

export function isExternalSecretAuthorized(input: {
  readonly authorization: ExternalSecretAuthorization;
  readonly allowlist: ReadonlySet<string>;
  readonly workspaceId: string;
  readonly purpose: ExternalSecretPurpose;
  readonly provider?: string;
  readonly envName: string;
}): boolean {
  const envName = input.envName.trim();
  if (
    envName.length === 0 ||
    isInfrastructureSecretEnvName(envName) ||
    !isAllowlistedExternalSecretName(envName, input.allowlist)
  ) {
    return false;
  }

  if (
    input.purpose !== EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER &&
    isModelProviderEnvironmentName(envName)
  ) {
    return false;
  }

  if (
    input.purpose === EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER &&
    !providerMatchesEnvironmentName(envName, input.provider)
  ) {
    return false;
  }

  if (input.authorization.legacyUnscoped) {
    return true;
  }

  return input.authorization.grants.some((grant) =>
    grantMatches(grant, {
      workspaceId: input.workspaceId,
      purpose: input.purpose,
      provider: input.provider,
      envName,
    }),
  );
}

function grantMatches(
  grant: ExternalSecretGrant,
  input: {
    readonly workspaceId: string;
    readonly purpose: ExternalSecretPurpose;
    readonly provider?: string;
    readonly envName: string;
  },
): boolean {
  if (grant.purpose !== input.purpose) {
    return false;
  }
  if (grant.workspaceId !== "*" && grant.workspaceId !== input.workspaceId) {
    return false;
  }
  if (grant.envName !== "*" && grant.envName !== input.envName) {
    return false;
  }
  if (input.purpose !== EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER) {
    return true;
  }
  return grant.provider === "*" || grant.provider === input.provider;
}

function providerMatchesEnvironmentName(
  envName: string,
  provider: string | undefined,
): boolean {
  const implied = MODEL_PROVIDER_ENV_NAMES[envName];
  if (implied === undefined) {
    return true;
  }
  return provider === implied;
}

function isExternalSecretPurpose(
  value: unknown,
): value is ExternalSecretPurpose {
  return (
    value === EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER ||
    value === EXTERNAL_SECRET_PURPOSES.CONNECTOR ||
    value === EXTERNAL_SECRET_PURPOSES.RUNTIME
  );
}
