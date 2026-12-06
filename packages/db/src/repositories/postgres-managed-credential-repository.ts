import { timingSafeEqual } from "node:crypto";

import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  DomainInvariantError,
  DuplicateManagedCredentialNameError,
  ManagedCredentialIdempotencyConflictError,
  type AppendManagedCredentialVersionInput,
  type AppendManagedCredentialVersionResult,
  type InsertManagedCredentialInput,
  type InsertManagedCredentialResult,
  type ManagedCredentialRecord,
  type ManagedCredentialRepository,
  type SaveManagedCredentialLifecycleInput,
  type SaveManagedCredentialVersionLifecycleInput,
} from "@osva/domain";
import { and, asc, eq } from "drizzle-orm";

import type { Database } from "../database.js";
import { securityAuditEventToRow } from "../mappers/identity-mapper.js";
import {
  managedCredentialFromRow,
  managedCredentialToRow,
  managedCredentialVersionFromRow,
  managedCredentialVersionToRow,
} from "../mappers/managed-credential-mapper.js";
import {
  POSTGRES_UNIQUE_VIOLATION,
  mapDatabaseError,
  postgresConstraintName,
  postgresErrorCode,
} from "../postgres-errors.js";
import {
  managedCredentialVersions,
  managedCredentials,
} from "../schema/managed-credentials.js";
import { securityAuditEvents } from "../schema/security-audit-events.js";

const CREATE_IDEMPOTENCY = "managed_credentials_workspace_idempotency_unique";
const CREATE_NAME = "managed_credentials_workspace_name_unique";
const VERSION_IDEMPOTENCY = "managed_credential_versions_idempotency_unique";
const VERSION_NUMBER = "managed_credential_versions_credential_version_unique";

export class PostgresManagedCredentialRepository implements ManagedCredentialRepository {
  constructor(private readonly database: Database) {}

  async insertCredential(
    input: InsertManagedCredentialInput,
  ): Promise<InsertManagedCredentialResult> {
    try {
      await this.database.db.transaction(async (tx) => {
        await tx.insert(managedCredentials).values({
          ...managedCredentialToRow(input.credential),
          idempotencyFingerprint: input.idempotencyFingerprint ?? null,
        });
        await tx
          .insert(managedCredentialVersions)
          .values(
            managedCredentialVersionToRow(
              input.version,
              input.idempotencyFingerprint,
            ),
          );
        await tx
          .insert(securityAuditEvents)
          .values(securityAuditEventToRow(input.auditEvent));
      });
      return { outcome: "created" };
    } catch (error) {
      if (postgresErrorCode(error) === POSTGRES_UNIQUE_VIOLATION) {
        const constraint = postgresConstraintName(error);
        if (
          constraint === CREATE_IDEMPOTENCY ||
          (constraint === CREATE_NAME &&
            input.credential.idempotencyKey !== undefined)
        ) {
          return this.replayCreate(input, constraint === CREATE_NAME);
        }
        if (constraint === CREATE_NAME) {
          throw new DuplicateManagedCredentialNameError(
            input.credential.workspaceId,
          );
        }
      }
      throw mapDatabaseError(error);
    }
  }

  async appendVersion(
    input: AppendManagedCredentialVersionInput,
  ): Promise<AppendManagedCredentialVersionResult> {
    try {
      await this.database.db.transaction(async (tx) => {
        await tx
          .update(managedCredentials)
          .set({
            currentVersion: input.credential.currentVersion,
            allowsCustomEndpoints: input.credential.allowsCustomEndpoints,
            updatedAt: input.credential.updatedAt,
          })
          .where(
            and(
              eq(managedCredentials.id, input.credential.id),
              eq(managedCredentials.workspaceId, input.credential.workspaceId),
            ),
          );
        await tx
          .insert(managedCredentialVersions)
          .values(
            managedCredentialVersionToRow(
              input.version,
              input.idempotencyFingerprint,
            ),
          );
        await tx
          .insert(securityAuditEvents)
          .values(securityAuditEventToRow(input.auditEvent));
      });
      return { outcome: "created" };
    } catch (error) {
      if (
        postgresErrorCode(error) === POSTGRES_UNIQUE_VIOLATION &&
        postgresConstraintName(error) === VERSION_IDEMPOTENCY
      ) {
        return this.replayVersion(input);
      }
      if (
        postgresErrorCode(error) === POSTGRES_UNIQUE_VIOLATION &&
        postgresConstraintName(error) === VERSION_NUMBER
      ) {
        throw new DomainInvariantError(
          "Managed credential version already exists.",
        );
      }
      throw mapDatabaseError(error);
    }
  }

  async saveLifecycle(
    input: SaveManagedCredentialLifecycleInput,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(managedCredentials)
        .set({
          status: input.credential.status,
          updatedAt: input.credential.updatedAt,
          disabledAt: input.credential.disabledAt ?? null,
          revokedAt: input.credential.revokedAt ?? null,
        })
        .where(
          and(
            eq(managedCredentials.id, input.credential.id),
            eq(managedCredentials.workspaceId, input.credential.workspaceId),
          ),
        );
      await tx
        .insert(securityAuditEvents)
        .values(securityAuditEventToRow(input.auditEvent));
    });
  }

  async saveVersionLifecycle(
    input: SaveManagedCredentialVersionLifecycleInput,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(managedCredentialVersions)
        .set({
          status: input.version.status,
          revokedAt: input.version.revokedAt ?? null,
        })
        .where(
          and(
            eq(managedCredentialVersions.id, input.version.id),
            eq(
              managedCredentialVersions.workspaceId,
              input.version.workspaceId,
            ),
          ),
        );
      await tx
        .insert(securityAuditEvents)
        .values(securityAuditEventToRow(input.auditEvent));
    });
  }

  async findByWorkspaceAndId(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ) {
    const [row] = await this.database.db
      .select()
      .from(managedCredentials)
      .where(
        and(
          eq(managedCredentials.workspaceId, workspaceId),
          eq(managedCredentials.id, credentialId),
        ),
      )
      .limit(1);
    return row === undefined ? null : managedCredentialFromRow(row);
  }

  async listByWorkspaceId(workspaceId: WorkspaceId) {
    const rows = await this.database.db
      .select()
      .from(managedCredentials)
      .where(eq(managedCredentials.workspaceId, workspaceId))
      .orderBy(asc(managedCredentials.createdAt));
    return rows.map(managedCredentialFromRow);
  }

  async listVersions(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
  ) {
    const rows = await this.database.db
      .select()
      .from(managedCredentialVersions)
      .where(
        and(
          eq(managedCredentialVersions.workspaceId, workspaceId),
          eq(managedCredentialVersions.credentialId, credentialId),
        ),
      )
      .orderBy(asc(managedCredentialVersions.version));
    return rows.map(managedCredentialVersionFromRow);
  }

  async findVersion(
    workspaceId: WorkspaceId,
    credentialId: ManagedCredentialId,
    credentialVersionId: ManagedCredentialVersionId,
  ): Promise<ManagedCredentialRecord | null> {
    const [versionRow] = await this.database.db
      .select()
      .from(managedCredentialVersions)
      .where(
        and(
          eq(managedCredentialVersions.workspaceId, workspaceId),
          eq(managedCredentialVersions.credentialId, credentialId),
          eq(managedCredentialVersions.id, credentialVersionId),
        ),
      )
      .limit(1);
    if (versionRow === undefined) {
      return null;
    }
    const credential = await this.findByWorkspaceAndId(
      workspaceId,
      credentialId,
    );
    if (credential === null) {
      return null;
    }
    return {
      credential,
      version: managedCredentialVersionFromRow(versionRow),
    };
  }

  private async replayCreate(
    input: InsertManagedCredentialInput,
    nameCollision: boolean,
  ): Promise<InsertManagedCredentialResult> {
    const key = input.credential.idempotencyKey;
    if (key === undefined || input.idempotencyFingerprint === undefined) {
      if (nameCollision) {
        throw new DuplicateManagedCredentialNameError(
          input.credential.workspaceId,
        );
      }
      throw new ManagedCredentialIdempotencyConflictError();
    }
    const [row] = await this.database.db
      .select()
      .from(managedCredentials)
      .where(
        and(
          eq(managedCredentials.workspaceId, input.credential.workspaceId),
          eq(managedCredentials.idempotencyKey, key),
        ),
      )
      .limit(1);
    if (row === undefined) {
      if (nameCollision) {
        throw new DuplicateManagedCredentialNameError(
          input.credential.workspaceId,
        );
      }
      throw new ManagedCredentialIdempotencyConflictError();
    }
    if (
      !fingerprintsMatch(
        row.idempotencyFingerprint,
        input.idempotencyFingerprint,
      )
    ) {
      throw new ManagedCredentialIdempotencyConflictError();
    }
    const credential = managedCredentialFromRow(row);
    const versions = await this.listVersions(
      credential.workspaceId,
      credential.id,
    );
    const version = versions[0];
    if (version === undefined) {
      throw new ManagedCredentialIdempotencyConflictError();
    }
    return { outcome: "replay", record: { credential, version } };
  }

  private async replayVersion(
    input: AppendManagedCredentialVersionInput,
  ): Promise<AppendManagedCredentialVersionResult> {
    const key = input.version.idempotencyKey;
    if (key === undefined || input.idempotencyFingerprint === undefined) {
      throw new ManagedCredentialIdempotencyConflictError();
    }
    const [row] = await this.database.db
      .select()
      .from(managedCredentialVersions)
      .where(
        and(
          eq(managedCredentialVersions.credentialId, input.credential.id),
          eq(managedCredentialVersions.idempotencyKey, key),
        ),
      )
      .limit(1);
    if (
      row === undefined ||
      row.workspaceId !== input.credential.workspaceId ||
      !fingerprintsMatch(
        row.idempotencyFingerprint,
        input.idempotencyFingerprint,
      )
    ) {
      throw new ManagedCredentialIdempotencyConflictError();
    }
    const credential = await this.findByWorkspaceAndId(
      input.credential.workspaceId,
      input.credential.id,
    );
    if (credential === null) {
      throw new ManagedCredentialIdempotencyConflictError();
    }
    return {
      outcome: "replay",
      record: {
        credential,
        version: managedCredentialVersionFromRow(row),
      },
    };
  }
}

function fingerprintsMatch(stored: Buffer | null, next: Buffer): boolean {
  if (stored === null || stored.length !== next.length) {
    return false;
  }
  return timingSafeEqual(stored, next);
}
