import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  ModelProviderConnectionVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { isManagedSecretReference } from "@osva-ai/contracts";

import {
  applyNormalizedVerification,
  normalizeConnectivityVerificationOutcome,
  resolveManagedCredentialBindingUsability,
  staleConnectivityFailureCode,
  toPublicModelConnectivityVerificationDiagnostics,
} from "./connectivity-verification-presentation.js";
import type { ModelProviderConnectionVersion } from "./model-provider-connection-version.js";
import type { ModelProviderConnectionVersionVerificationRecord } from "./model-connectivity-verification.js";
import type { ModelConnectivityVerificationRepository } from "./ports/model-connectivity-verification-repository.js";
import type {
  ManagedCredentialRecord,
  ManagedCredentialRepository,
} from "./ports/managed-credential-repository.js";

export interface ModelProviderConnectionVersionVerificationView {
  readonly connectionVersionId: ModelProviderConnectionVersionId;
  readonly kind: "ACCOUNT" | "INFERENCE";
  readonly outcome: "TESTING" | "READY" | "FAILED";
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics:
    { readonly summary?: string; readonly providerCode?: string } | undefined;
  readonly bindingCredentialVersionId: string | undefined;
  readonly testedModel: string | undefined;
  readonly credentialUsable: boolean;
}

export type ManagedCredentialVersionLookup = (
  credentialId: string,
  credentialVersionId: string,
) => ManagedCredentialRecord | null | undefined;

function lookupKey(credentialId: string, credentialVersionId: string): string {
  return `${credentialId}:${credentialVersionId}`;
}

export async function createManagedCredentialVersionLookup(input: {
  readonly workspaceId: WorkspaceId;
  readonly managedCredentials?: ManagedCredentialRepository;
  readonly bindings: ReadonlyArray<{
    readonly credentialId: string;
    readonly credentialVersionId: string;
  }>;
}): Promise<ManagedCredentialVersionLookup> {
  const cache = new Map<string, ManagedCredentialRecord | null>();
  if (input.managedCredentials === undefined || input.bindings.length === 0) {
    return () => undefined;
  }
  const byCredential = new Map<string, Set<string>>();
  for (const binding of input.bindings) {
    if (
      binding.credentialId.length === 0 ||
      binding.credentialVersionId.length === 0
    ) {
      continue;
    }
    const versions =
      byCredential.get(binding.credentialId) ?? new Set<string>();
    versions.add(binding.credentialVersionId);
    byCredential.set(binding.credentialId, versions);
  }
  for (const [credentialId, versionIds] of byCredential) {
    const credential = await input.managedCredentials.findByWorkspaceAndId(
      input.workspaceId,
      credentialId as ManagedCredentialId,
    );
    if (credential === null) {
      for (const versionId of versionIds) {
        cache.set(lookupKey(credentialId, versionId), null);
      }
      continue;
    }
    const versions = await input.managedCredentials.listVersions(
      input.workspaceId,
      credentialId as ManagedCredentialId,
    );
    const versionById = new Map(
      versions.map((version) => [version.id, version]),
    );
    for (const versionId of versionIds) {
      const version = versionById.get(versionId as ManagedCredentialVersionId);
      cache.set(
        lookupKey(credentialId, versionId),
        version === undefined ? null : { credential, version },
      );
    }
  }
  return (credentialId, credentialVersionId) =>
    cache.get(lookupKey(credentialId, credentialVersionId));
}

function collectCredentialBindingsFromConnectionVersions(
  versions: readonly ModelProviderConnectionVersion[],
  bindingCredentialVersionId?: string,
): Array<{
  readonly credentialId: string;
  readonly credentialVersionId: string;
}> {
  const bindings: Array<{
    readonly credentialId: string;
    readonly credentialVersionId: string;
  }> = [];
  for (const version of versions) {
    const reference = version.credentialRef;
    if (reference === undefined || !isManagedSecretReference(reference)) {
      continue;
    }
    const credentialId = reference.credentialId;
    const credentialVersionId =
      bindingCredentialVersionId ?? reference.credentialVersionId;
    if (
      credentialId !== undefined &&
      credentialVersionId !== undefined &&
      credentialId.length > 0 &&
      credentialVersionId.length > 0
    ) {
      bindings.push({ credentialId, credentialVersionId });
    }
  }
  return bindings;
}

export async function buildConnectionVersionVerificationViews(input: {
  readonly workspaceId: WorkspaceId;
  readonly versions: readonly ModelProviderConnectionVersion[];
  readonly verifications: ModelConnectivityVerificationRepository;
  readonly managedCredentials?: ManagedCredentialRepository;
  readonly now: Date;
}): Promise<readonly ModelProviderConnectionVersionVerificationView[]> {
  const records: ModelProviderConnectionVersionVerificationRecord[] = [];
  for (const version of input.versions) {
    const record =
      await input.verifications.findModelProviderConnectionVersionVerification(
        version.id,
      );
    if (record !== null) {
      records.push(record);
    }
  }
  const bindingInputs = [
    ...collectCredentialBindingsFromConnectionVersions(input.versions),
    ...records.flatMap((record) => {
      const version = input.versions.find(
        (v) => v.id === record.connectionVersionId,
      );
      if (
        version === undefined ||
        record.bindingCredentialVersionId === undefined
      ) {
        return [];
      }
      return collectCredentialBindingsFromConnectionVersions(
        [version],
        record.bindingCredentialVersionId,
      );
    }),
  ];
  const credentialLookup = await createManagedCredentialVersionLookup({
    workspaceId: input.workspaceId,
    managedCredentials: input.managedCredentials,
    bindings: bindingInputs,
  });

  const views: ModelProviderConnectionVersionVerificationView[] = [];
  for (const record of records) {
    const normalized = applyNormalizedVerification(record, input.now);
    const outcome = normalizeConnectivityVerificationOutcome({
      outcome: normalized.outcome,
      checkedAt: normalized.checkedAt,
      now: input.now,
    });
    const failureCode =
      normalized.failureCode ??
      (outcome === "FAILED" && record.outcome === "TESTING"
        ? staleConnectivityFailureCode(
            record.outcome,
            record.checkedAt,
            input.now,
          )
        : undefined);
    const credentialUsable = await resolveVersionCredentialUsable({
      workspaceId: input.workspaceId,
      version: input.versions.find((v) => v.id === record.connectionVersionId),
      bindingCredentialVersionId: record.bindingCredentialVersionId,
      managedCredentials: input.managedCredentials,
      credentialLookup,
    });
    views.push({
      connectionVersionId: record.connectionVersionId,
      kind: record.kind,
      outcome,
      checkedAt: normalized.checkedAt,
      lastSuccessAt: normalized.lastSuccessAt,
      failureCode,
      diagnostics: toPublicModelConnectivityVerificationDiagnostics(
        normalized.diagnostics,
      ),
      bindingCredentialVersionId: record.bindingCredentialVersionId,
      testedModel: record.testedModel,
      credentialUsable,
    });
  }
  return views;
}

export async function resolveVersionCredentialUsable(input: {
  readonly workspaceId: WorkspaceId;
  readonly version: ModelProviderConnectionVersion | undefined;
  readonly bindingCredentialVersionId: string | undefined;
  readonly managedCredentials?: ManagedCredentialRepository;
  readonly credentialLookup?: ManagedCredentialVersionLookup;
}): Promise<boolean> {
  const reference = input.version?.credentialRef;
  if (reference === undefined) {
    return true;
  }
  if (!isManagedSecretReference(reference)) {
    return true;
  }
  if (input.managedCredentials === undefined) {
    return true;
  }
  const credentialId = reference.credentialId;
  const versionId =
    input.bindingCredentialVersionId ?? reference.credentialVersionId;
  if (credentialId === undefined || versionId === undefined) {
    return false;
  }
  const cached = input.credentialLookup?.(credentialId, versionId);
  const record =
    cached !== undefined
      ? cached
      : await input.managedCredentials.findVersion(
          input.workspaceId,
          credentialId as ManagedCredentialId,
          versionId as ManagedCredentialVersionId,
        );
  const usability = resolveManagedCredentialBindingUsability({
    credential: record?.credential ?? null,
    version: record?.version ?? null,
  });
  return usability.usable;
}

export async function resolveProfileVersionCredentialUsable(input: {
  readonly workspaceId: WorkspaceId;
  readonly credentialId: string | undefined;
  readonly credentialVersionId: string | undefined;
  readonly managedCredentials?: ManagedCredentialRepository;
  readonly credentialLookup?: ManagedCredentialVersionLookup;
}): Promise<boolean> {
  if (
    input.credentialId === undefined ||
    input.credentialVersionId === undefined ||
    input.managedCredentials === undefined
  ) {
    return true;
  }
  const cached = input.credentialLookup?.(
    input.credentialId,
    input.credentialVersionId,
  );
  const record =
    cached !== undefined
      ? cached
      : await input.managedCredentials.findVersion(
          input.workspaceId,
          input.credentialId as ManagedCredentialId,
          input.credentialVersionId as ManagedCredentialVersionId,
        );
  return resolveManagedCredentialBindingUsability({
    credential: record?.credential ?? null,
    version: record?.version ?? null,
  }).usable;
}
