import type { ModelProfileVersionId } from "@osva-ai/contracts";
import type { ModelProviderConnectionVersionId } from "@osva-ai/contracts";
import type {
  BeginModelProfileVersionVerificationInput,
  BeginModelProviderConnectionVersionVerificationInput,
  CompleteModelProfileVersionVerificationInput,
  CompleteModelProviderConnectionVersionVerificationInput,
  ModelConnectivityVerificationRepository,
} from "@osva/domain";
import { and, eq, inArray } from "drizzle-orm";

import type { Database } from "../database.js";
import {
  diagnosticsToJson,
  modelProfileVersionVerificationFromRow,
  modelProviderConnectionVersionVerificationFromRow,
} from "../mappers/model-connectivity-verification-mapper.js";
import {
  modelProfileVersionVerifications,
  modelProviderConnectionVersionVerifications,
} from "../schema/model-connectivity-verifications.js";

export class PostgresModelConnectivityVerificationRepository implements ModelConnectivityVerificationRepository {
  constructor(private readonly database: Database) {}

  async findModelProfileVersionVerification(
    modelProfileVersionId: ModelProfileVersionId,
  ) {
    const [row] = await this.database.db
      .select()
      .from(modelProfileVersionVerifications)
      .where(
        eq(
          modelProfileVersionVerifications.modelProfileVersionId,
          modelProfileVersionId,
        ),
      )
      .limit(1);
    return row === undefined
      ? null
      : modelProfileVersionVerificationFromRow(row);
  }

  async listModelProfileVersionVerifications(
    modelProfileVersionIds: readonly ModelProfileVersionId[],
  ) {
    if (modelProfileVersionIds.length === 0) {
      return [];
    }
    const rows = await this.database.db
      .select()
      .from(modelProfileVersionVerifications)
      .where(
        inArray(modelProfileVersionVerifications.modelProfileVersionId, [
          ...modelProfileVersionIds,
        ]),
      );
    return rows.map((row) => modelProfileVersionVerificationFromRow(row));
  }

  async beginModelProfileVersionVerification(
    input: BeginModelProfileVersionVerificationInput,
  ): Promise<void> {
    await this.database.db
      .insert(modelProfileVersionVerifications)
      .values({
        modelProfileVersionId: input.modelProfileVersionId,
        workspaceId: input.workspaceId,
        outcome: "TESTING",
        checkedAt: input.checkedAt,
        lastSuccessAt: null,
        failureCode: null,
        diagnosticsJson: null,
        bindingConnectionVersionId: input.binding.connectionVersionId,
        bindingCredentialVersionId: input.binding.credentialVersionId ?? null,
        attemptId: input.attemptId,
      })
      .onConflictDoUpdate({
        target: modelProfileVersionVerifications.modelProfileVersionId,
        set: {
          workspaceId: input.workspaceId,
          outcome: "TESTING",
          checkedAt: input.checkedAt,
          lastSuccessAt: null,
          bindingConnectionVersionId: input.binding.connectionVersionId,
          bindingCredentialVersionId: input.binding.credentialVersionId ?? null,
          attemptId: input.attemptId,
          failureCode: null,
          diagnosticsJson: null,
        },
      });
  }

  async completeModelProfileVersionVerification(
    input: CompleteModelProfileVersionVerificationInput,
  ): Promise<boolean> {
    const rows = await this.database.db
      .update(modelProfileVersionVerifications)
      .set({
        outcome: input.outcome,
        checkedAt: input.checkedAt,
        lastSuccessAt: input.lastSuccessAt,
        failureCode: input.failureCode ?? null,
        diagnosticsJson: diagnosticsToJson(input.diagnostics),
      })
      .where(
        and(
          eq(
            modelProfileVersionVerifications.modelProfileVersionId,
            input.modelProfileVersionId,
          ),
          eq(modelProfileVersionVerifications.attemptId, input.attemptId),
        ),
      )
      .returning();
    return rows.length > 0;
  }

  async findModelProviderConnectionVersionVerification(
    connectionVersionId: ModelProviderConnectionVersionId,
  ) {
    const [row] = await this.database.db
      .select()
      .from(modelProviderConnectionVersionVerifications)
      .where(
        eq(
          modelProviderConnectionVersionVerifications.connectionVersionId,
          connectionVersionId,
        ),
      )
      .limit(1);
    return row === undefined
      ? null
      : modelProviderConnectionVersionVerificationFromRow(row);
  }

  async beginModelProviderConnectionVersionVerification(
    input: BeginModelProviderConnectionVersionVerificationInput,
  ): Promise<void> {
    await this.database.db
      .insert(modelProviderConnectionVersionVerifications)
      .values({
        connectionVersionId: input.connectionVersionId,
        workspaceId: input.workspaceId,
        kind: input.kind,
        outcome: "TESTING",
        checkedAt: input.checkedAt,
        lastSuccessAt: null,
        failureCode: null,
        diagnosticsJson: null,
        bindingCredentialVersionId: input.bindingCredentialVersionId ?? null,
        testedModel: input.testedModel ?? null,
        attemptId: input.attemptId,
      })
      .onConflictDoUpdate({
        target: modelProviderConnectionVersionVerifications.connectionVersionId,
        set: {
          kind: input.kind,
          outcome: "TESTING",
          checkedAt: input.checkedAt,
          bindingCredentialVersionId: input.bindingCredentialVersionId ?? null,
          testedModel: input.testedModel ?? null,
          attemptId: input.attemptId,
          failureCode: null,
          diagnosticsJson: null,
        },
      });
  }

  async completeModelProviderConnectionVersionVerification(
    input: CompleteModelProviderConnectionVersionVerificationInput,
  ): Promise<boolean> {
    const rows = await this.database.db
      .update(modelProviderConnectionVersionVerifications)
      .set({
        outcome: input.outcome,
        checkedAt: input.checkedAt,
        lastSuccessAt: input.lastSuccessAt,
        failureCode: input.failureCode ?? null,
        diagnosticsJson: diagnosticsToJson(input.diagnostics),
      })
      .where(
        and(
          eq(
            modelProviderConnectionVersionVerifications.connectionVersionId,
            input.connectionVersionId,
          ),
          eq(
            modelProviderConnectionVersionVerifications.attemptId,
            input.attemptId,
          ),
        ),
      )
      .returning();
    return rows.length > 0;
  }
}
