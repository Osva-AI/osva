import {
  isManagedSecretReference,
  type ModelProviderConnectionTestResult,
} from "@osva-ai/contracts";
import type { ModelProfileVersionId } from "@osva-ai/contracts";

import type { ModelProviderConnectionVersion } from "./model-provider-connection-version.js";
import type {
  ModelConnectivityVerificationDiagnostics,
  ModelProfileVersionVerificationRecord,
} from "./model-connectivity-verification.js";
import {
  type ModelProviderConnectionTestExecutionResult,
  toModelProviderConnectionTestResult,
} from "./model-connectivity-verification.js";
import type { ModelConnectivityVerificationRepository } from "./ports/model-connectivity-verification-repository.js";

export function resolveConnectionVersionCredentialVersionId(
  version: ModelProviderConnectionVersion,
): string | undefined {
  const reference = version.credentialRef;
  if (reference === undefined || !isManagedSecretReference(reference)) {
    return undefined;
  }
  return reference.credentialVersionId;
}

export function diagnosticsFromTestResult(
  result: ModelProviderConnectionTestResult,
): ModelConnectivityVerificationDiagnostics | undefined {
  if (result.code === undefined || result.code.length === 0) {
    return undefined;
  }
  return { providerCode: result.code };
}

export function diagnosticsFromTestExecution(
  result: ModelProviderConnectionTestExecutionResult,
): ModelConnectivityVerificationDiagnostics | undefined {
  if (result.verificationDiagnostics !== undefined) {
    return result.verificationDiagnostics;
  }
  return diagnosticsFromTestResult(result);
}

export async function recordModelProfileConnectivityTest(input: {
  readonly verifications: ModelConnectivityVerificationRepository;
  readonly ids: { createId(): string };
  readonly clock: { now(): Date };
  readonly modelProfileVersionId: ModelProfileVersionId;
  readonly workspaceId: string;
  readonly connectionVersion: ModelProviderConnectionVersion;
  readonly run: () => Promise<ModelProviderConnectionTestExecutionResult>;
}): Promise<ModelProviderConnectionTestResult> {
  const attemptId = input.ids.createId();
  const checkedAt = input.clock.now();
  const binding = {
    connectionVersionId: input.connectionVersion.id,
    credentialVersionId: resolveConnectionVersionCredentialVersionId(
      input.connectionVersion,
    ),
  };

  await input.verifications.beginModelProfileVersionVerification({
    modelProfileVersionId: input.modelProfileVersionId,
    workspaceId:
      input.workspaceId as ModelProfileVersionVerificationRecord["workspaceId"],
    binding,
    attemptId,
    checkedAt,
  });

  const result = await input.run();
  const completedAt = input.clock.now();
  const successAt =
    result.status === "READY" ? new Date(result.checkedAt) : undefined;
  await input.verifications.completeModelProfileVersionVerification({
    modelProfileVersionId: input.modelProfileVersionId,
    attemptId,
    outcome: result.status,
    checkedAt: completedAt,
    lastSuccessAt: successAt,
    failureCode:
      result.status === "FAILED" &&
      result.code !== undefined &&
      result.code.length > 0
        ? result.code
        : undefined,
    diagnostics: diagnosticsFromTestExecution(result),
  });

  return toModelProviderConnectionTestResult(result);
}

export async function recordModelProviderConnectionConnectivityTest(input: {
  readonly verifications: ModelConnectivityVerificationRepository;
  readonly ids: { createId(): string };
  readonly clock: { now(): Date };
  readonly connectionVersion: ModelProviderConnectionVersion;
  readonly workspaceId: string;
  readonly testedModel: string;
  readonly run: () => Promise<ModelProviderConnectionTestExecutionResult>;
}): Promise<ModelProviderConnectionTestResult> {
  const attemptId = input.ids.createId();
  const checkedAt = input.clock.now();
  const credentialVersionId = resolveConnectionVersionCredentialVersionId(
    input.connectionVersion,
  );

  await input.verifications.beginModelProviderConnectionVersionVerification({
    connectionVersionId: input.connectionVersion.id,
    workspaceId:
      input.workspaceId as ModelProfileVersionVerificationRecord["workspaceId"],
    kind: "INFERENCE",
    bindingCredentialVersionId: credentialVersionId,
    testedModel: input.testedModel,
    attemptId,
    checkedAt,
  });

  const result = await input.run();
  const successAt =
    result.status === "READY" ? new Date(result.checkedAt) : undefined;
  await input.verifications.completeModelProviderConnectionVersionVerification({
    connectionVersionId: input.connectionVersion.id,
    attemptId,
    outcome: result.status,
    checkedAt: input.clock.now(),
    lastSuccessAt: successAt,
    failureCode:
      result.status === "FAILED" &&
      result.code !== undefined &&
      result.code.length > 0
        ? result.code
        : undefined,
    diagnostics: diagnosticsFromTestExecution(result),
  });

  return toModelProviderConnectionTestResult(result);
}
