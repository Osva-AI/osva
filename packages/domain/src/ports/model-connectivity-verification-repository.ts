import type { ModelProfileVersionId, WorkspaceId } from "@osva-ai/contracts";
import type { ModelProviderConnectionVersionId } from "@osva-ai/contracts";

import type {
  ModelConnectivityVerificationDiagnostics,
  ModelConnectivityVerificationBinding,
  ModelConnectivityVerificationOutcome,
  ModelProfileVersionVerificationRecord,
  ModelProviderConnectionVerificationKind,
  ModelProviderConnectionVersionVerificationRecord,
} from "../model-connectivity-verification.js";

export interface BeginModelProfileVersionVerificationInput {
  readonly modelProfileVersionId: ModelProfileVersionId;
  readonly workspaceId: WorkspaceId;
  readonly binding: ModelConnectivityVerificationBinding;
  readonly attemptId: string;
  readonly checkedAt: Date;
}

export interface CompleteModelProfileVersionVerificationInput {
  readonly modelProfileVersionId: ModelProfileVersionId;
  readonly attemptId: string;
  readonly outcome: Exclude<ModelConnectivityVerificationOutcome, "TESTING">;
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics: ModelConnectivityVerificationDiagnostics | undefined;
}

export interface BeginModelProviderConnectionVersionVerificationInput {
  readonly connectionVersionId: ModelProviderConnectionVersionId;
  readonly workspaceId: WorkspaceId;
  readonly kind: ModelProviderConnectionVerificationKind;
  readonly bindingCredentialVersionId: string | undefined;
  readonly testedModel: string | undefined;
  readonly attemptId: string;
  readonly checkedAt: Date;
}

export interface CompleteModelProviderConnectionVersionVerificationInput {
  readonly connectionVersionId: ModelProviderConnectionVersionId;
  readonly attemptId: string;
  readonly outcome: Exclude<ModelConnectivityVerificationOutcome, "TESTING">;
  readonly checkedAt: Date;
  readonly lastSuccessAt: Date | undefined;
  readonly failureCode: string | undefined;
  readonly diagnostics: ModelConnectivityVerificationDiagnostics | undefined;
}

export interface ModelConnectivityVerificationRepository {
  findModelProfileVersionVerification(
    modelProfileVersionId: ModelProfileVersionId,
  ): Promise<ModelProfileVersionVerificationRecord | null>;
  listModelProfileVersionVerifications(
    modelProfileVersionIds: readonly ModelProfileVersionId[],
  ): Promise<readonly ModelProfileVersionVerificationRecord[]>;
  beginModelProfileVersionVerification(
    input: BeginModelProfileVersionVerificationInput,
  ): Promise<void>;
  completeModelProfileVersionVerification(
    input: CompleteModelProfileVersionVerificationInput,
  ): Promise<boolean>;

  findModelProviderConnectionVersionVerification(
    connectionVersionId: ModelProviderConnectionVersionId,
  ): Promise<ModelProviderConnectionVersionVerificationRecord | null>;
  beginModelProviderConnectionVersionVerification(
    input: BeginModelProviderConnectionVersionVerificationInput,
  ): Promise<void>;
  completeModelProviderConnectionVersionVerification(
    input: CompleteModelProviderConnectionVersionVerificationInput,
  ): Promise<boolean>;
}
