import type {
  ModelProviderConnectionEndpoint,
  ModelProviderConnectionId,
  ModelProviderConnectionVersionId,
  SecretReference,
} from "@osva-ai/contracts";
import {
  MANAGED_SECRET_REFERENCE_KEY,
  SECRET_REFERENCE_SOURCES,
  isAllowedRemoteRuntimeEndpoint,
  isAnthropicProviderWorkspaceId,
} from "@osva-ai/contracts";

import { DomainInvariantError } from "./errors.js";
import {
  copyInstant,
  deepFreeze,
  requireNonEmptyString,
  requirePositiveInteger,
} from "./internals.js";

export interface ModelProviderConnectionVersionProps {
  readonly id: ModelProviderConnectionVersionId;
  readonly connectionId: ModelProviderConnectionId;
  readonly version: number;
  readonly endpoint?: ModelProviderConnectionEndpoint;
  readonly credentialRef?: SecretReference;
  readonly createdAt: Date;
}

export class ModelProviderConnectionVersion {
  readonly id: ModelProviderConnectionVersionId;
  readonly connectionId: ModelProviderConnectionId;
  readonly version: number;
  readonly endpoint: ModelProviderConnectionEndpoint | undefined;
  readonly credentialRef: SecretReference | undefined;
  readonly createdAt: Date;

  private constructor(props: ModelProviderConnectionVersionProps) {
    this.id = props.id;
    this.connectionId = props.connectionId;
    this.version = props.version;
    this.endpoint = props.endpoint;
    this.credentialRef = props.credentialRef;
    this.createdAt = props.createdAt;
  }

  static create(
    props: ModelProviderConnectionVersionProps,
  ): ModelProviderConnectionVersion {
    if (!props.id) {
      throw new DomainInvariantError(
        "ModelProviderConnectionVersion.id is required.",
      );
    }

    if (!props.connectionId) {
      throw new DomainInvariantError(
        "ModelProviderConnectionVersion.connectionId is required.",
      );
    }

    const endpoint =
      props.endpoint === undefined
        ? undefined
        : validateEndpoint(props.endpoint);
    const credentialRef =
      props.credentialRef === undefined
        ? undefined
        : validateCredentialRef(props.credentialRef);

    return Object.freeze(
      new ModelProviderConnectionVersion({
        id: props.id,
        connectionId: props.connectionId,
        version: requirePositiveInteger(
          props.version,
          "ModelProviderConnectionVersion.version",
        ),
        endpoint,
        credentialRef,
        createdAt: copyInstant(props.createdAt),
      }),
    );
  }
}

function validateEndpoint(
  endpoint: ModelProviderConnectionEndpoint,
): ModelProviderConnectionEndpoint {
  const baseUrl = requireNonEmptyString(
    endpoint.baseUrl,
    "ModelProviderConnectionVersion.endpoint.baseUrl",
  );
  if (!isAllowedRemoteRuntimeEndpoint(baseUrl)) {
    throw new DomainInvariantError(
      "ModelProviderConnectionVersion.endpoint.baseUrl must be a valid http(s) URL without embedded credentials.",
    );
  }

  const anthropicWorkspaceId =
    endpoint.anthropicWorkspaceId === undefined
      ? undefined
      : endpoint.anthropicWorkspaceId.trim();
  if (
    anthropicWorkspaceId !== undefined &&
    !isAnthropicProviderWorkspaceId(anthropicWorkspaceId)
  ) {
    throw new DomainInvariantError(
      "ModelProviderConnectionVersion.endpoint.anthropicWorkspaceId is invalid.",
    );
  }

  return deepFreeze({
    baseUrl,
    ...(endpoint.allowPrivateNetworks === undefined
      ? {}
      : { allowPrivateNetworks: endpoint.allowPrivateNetworks }),
    ...(endpoint.authorizeCredentialUse === undefined
      ? {}
      : { authorizeCredentialUse: endpoint.authorizeCredentialUse === true }),
    ...(anthropicWorkspaceId === undefined ? {} : { anthropicWorkspaceId }),
  });
}

function validateCredentialRef(reference: SecretReference): SecretReference {
  const key = requireNonEmptyString(reference.key, "SecretReference.key");
  if (key.length > 128) {
    throw new DomainInvariantError(
      "SecretReference.key must be at most 128 characters.",
    );
  }

  if (reference.source === SECRET_REFERENCE_SOURCES.MANAGED) {
    if (key !== MANAGED_SECRET_REFERENCE_KEY) {
      throw new DomainInvariantError(
        "Managed SecretReference.key must use the managed marker.",
      );
    }
    return deepFreeze({
      key,
      source: SECRET_REFERENCE_SOURCES.MANAGED,
      credentialId: requireNonEmptyString(
        reference.credentialId ?? "",
        "SecretReference.credentialId",
      ),
      credentialVersionId: requireNonEmptyString(
        reference.credentialVersionId ?? "",
        "SecretReference.credentialVersionId",
      ),
    });
  }

  if (
    reference.source !== undefined &&
    reference.source !== SECRET_REFERENCE_SOURCES.ENVIRONMENT
  ) {
    throw new DomainInvariantError("SecretReference.source is invalid.");
  }
  if (
    reference.credentialId !== undefined ||
    reference.credentialVersionId !== undefined
  ) {
    throw new DomainInvariantError(
      "Environment SecretReference cannot include managed credential identifiers.",
    );
  }

  return deepFreeze({
    key,
    ...(reference.source === SECRET_REFERENCE_SOURCES.ENVIRONMENT
      ? { source: SECRET_REFERENCE_SOURCES.ENVIRONMENT }
      : {}),
  });
}
