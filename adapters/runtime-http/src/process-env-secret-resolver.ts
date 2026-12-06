import {
  isManagedSecretReference,
  type SecretReference,
  type SecretResolutionContext,
  type SecretResolver,
} from "@osva-ai/contracts";
import {
  EXTERNAL_SECRET_GRANTS_ENV,
  HERMETIC_VITEST_EXTERNAL_SECRET_GRANTS_JSON,
  externalSecretAllowlistFromEnv,
  isExternalSecretAuthorized,
  loadExternalSecretAuthorization,
  type ExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";

import { SecretNotFoundError } from "./errors.js";

export interface ProcessEnvSecretResolverOptions {
  readonly allowlist?: ReadonlySet<string>;
  readonly authorization?: ExternalSecretAuthorization;
}

/**
 * Vitest web and worker processes receive explicit wildcard grants when the
 * operator did not set OSVA_EXTERNAL_SECRET_GRANTS. Production never calls this.
 * Provider key names remain blocked for connector and runtime purposes.
 */
export function applyHermeticExternalSecretGrants(
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (
    process.env.VITEST === "true" &&
    env[EXTERNAL_SECRET_GRANTS_ENV] === undefined
  ) {
    return {
      ...env,
      [EXTERNAL_SECRET_GRANTS_ENV]: HERMETIC_VITEST_EXTERNAL_SECRET_GRANTS_JSON,
    };
  }
  return env;
}

/**
 * Resolves operator-allowlisted environment SecretReferences.
 * Managed credential references are rejected here; they resolve through the
 * managed credential store. Secret values are never logged.
 */
export class ProcessEnvSecretResolver implements SecretResolver {
  private readonly allowlist: ReadonlySet<string>;
  private readonly authorization: ExternalSecretAuthorization;

  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    options: ProcessEnvSecretResolverOptions = {},
  ) {
    this.allowlist =
      options.allowlist ?? externalSecretAllowlistFromEnv(this.env);
    this.authorization =
      options.authorization ?? loadExternalSecretAuthorization(this.env);
  }

  async resolve(
    secretReference: SecretReference,
    context?: SecretResolutionContext,
  ): Promise<string> {
    if (
      isManagedSecretReference(secretReference) ||
      context === undefined ||
      !isExternalSecretAuthorized({
        authorization: this.authorization,
        allowlist: this.allowlist,
        workspaceId: context.workspaceId,
        purpose: context.purpose,
        provider: context.provider,
        envName: secretReference.key,
      })
    ) {
      throw new SecretNotFoundError(secretReference.key);
    }

    const value = this.env[secretReference.key]?.trim() ?? "";
    if (value.length === 0) {
      throw new SecretNotFoundError(secretReference.key);
    }

    return value;
  }
}
