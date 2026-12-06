import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  ModelProvider,
  ModelProviderConnectionEndpoint,
  SecretReference,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  AUTHORIZATION_ACTIONS,
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_STATUSES,
  MANAGED_CREDENTIAL_VERSION_STATUSES,
  credentialEndpointRequiresExplicitAuthorization,
  isManagedSecretReference,
  normalizeProviderCredentialEndpoint,
} from "@osva-ai/contracts";
import {
  EXTERNAL_SECRET_PURPOSES,
  isExternalSecretAuthorized,
  type ExternalSecretAuthorization,
} from "@osva-ai/contracts/external-secret-policy";

import {
  controlPlaneWorkspaceId,
  requireControlPlaneAuthorization,
  type ControlPlaneScope,
} from "./control-plane.js";
import { CONTROL_PLANE_RESOURCE_KINDS } from "./control-plane-resource-kinds.js";
import {
  ManagedCredentialNotFoundError,
  ManagedCredentialVersionNotFoundError,
  ModelProviderConnectionBindingError,
} from "./errors.js";
import type { ManagedCredentialRepository } from "./ports/managed-credential-repository.js";

const CREDENTIAL_RESOURCE = {
  kind: CONTROL_PLANE_RESOURCE_KINDS.managedCredential,
};

export async function assertAppendedProviderCredentialBinding(input: {
  readonly scope: ControlPlaneScope;
  readonly provider: ModelProvider;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly credentialRef: SecretReference | undefined;
  readonly managedCredentials: ManagedCredentialRepository | undefined;
  readonly allowlist: ReadonlySet<string>;
  readonly externalSecretAuthorization?: ExternalSecretAuthorization;
}): Promise<void> {
  const custom = credentialEndpointRequiresExplicitAuthorization(
    input.provider,
    input.endpoint,
  );
  if (custom && input.endpoint?.authorizeCredentialUse !== true) {
    throw new ModelProviderConnectionBindingError(
      "Custom provider endpoints require authorizeCredentialUse before a credential can be sent.",
    );
  }
  if (custom && input.endpoint?.authorizeCredentialUse === true) {
    requireControlPlaneAuthorization(
      input.scope,
      AUTHORIZATION_ACTIONS.ADMIN,
      CREDENTIAL_RESOURCE,
    );
  }

  if (input.credentialRef === undefined) {
    if (custom) {
      throw new ModelProviderConnectionBindingError(
        "Custom provider endpoints require an explicit credential reference.",
      );
    }
    return;
  }

  const workspaceId = controlPlaneWorkspaceId(input.scope);
  if (isManagedSecretReference(input.credentialRef)) {
    await assertManagedBinding({
      workspaceId,
      provider: input.provider,
      endpoint: input.endpoint,
      custom,
      credentialId: input.credentialRef.credentialId as ManagedCredentialId,
      credentialVersionId: input.credentialRef
        .credentialVersionId as ManagedCredentialVersionId,
      managedCredentials: input.managedCredentials,
    });
    return;
  }

  if (
    !isExternalSecretAuthorized({
      authorization: input.externalSecretAuthorization ?? {
        grants: [],
        legacyUnscoped: false,
      },
      allowlist: input.allowlist,
      workspaceId,
      purpose: EXTERNAL_SECRET_PURPOSES.MODEL_PROVIDER,
      provider: input.provider,
      envName: input.credentialRef.key,
    })
  ) {
    throw new ModelProviderConnectionBindingError(
      "The external secret reference is not authorized for this workspace.",
    );
  }
}

async function assertManagedBinding(input: {
  readonly workspaceId: WorkspaceId;
  readonly provider: ModelProvider;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly custom: boolean;
  readonly credentialId: ManagedCredentialId;
  readonly credentialVersionId: ManagedCredentialVersionId;
  readonly managedCredentials: ManagedCredentialRepository | undefined;
}): Promise<void> {
  if (input.managedCredentials === undefined) {
    throw new ModelProviderConnectionBindingError(
      "Managed credentials are not configured.",
    );
  }

  const record = await input.managedCredentials.findVersion(
    input.workspaceId,
    input.credentialId,
    input.credentialVersionId,
  );
  if (record === null) {
    const credential = await input.managedCredentials.findByWorkspaceAndId(
      input.workspaceId,
      input.credentialId,
    );
    if (credential === null) {
      throw new ManagedCredentialNotFoundError(input.credentialId);
    }
    throw new ManagedCredentialVersionNotFoundError(input.credentialVersionId);
  }

  if (
    record.credential.purpose !==
      MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY ||
    record.credential.provider !== input.provider ||
    record.version.provider !== input.provider
  ) {
    throw new ModelProviderConnectionBindingError(
      "The managed credential is not valid for this provider connection.",
    );
  }
  if (
    record.credential.status !== MANAGED_CREDENTIAL_STATUSES.ACTIVE ||
    record.version.status !== MANAGED_CREDENTIAL_VERSION_STATUSES.ACTIVE
  ) {
    throw new ModelProviderConnectionBindingError(
      "The managed credential cannot be bound while it is inactive.",
    );
  }
  if (input.custom) {
    const approved = normalizeProviderCredentialEndpoint(
      input.endpoint?.baseUrl ?? "",
    );
    if (
      approved === undefined ||
      record.credential.allowsCustomEndpoints !== true ||
      record.version.approvedCustomEndpoint !== approved
    ) {
      throw new ModelProviderConnectionBindingError(
        "The managed credential is not authorized for this endpoint.",
      );
    }
  }
}
