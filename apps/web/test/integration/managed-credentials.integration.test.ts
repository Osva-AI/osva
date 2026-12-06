import { randomBytes } from "node:crypto";

import type { ApiKeyId, WorkspaceId } from "@osva-ai/contracts";
import {
  AUTHENTICATION_METHODS,
  COMMUNITY_EDITION_ROLES,
} from "@osva-ai/contracts";
import { AesGcmCredentialEncryptor } from "@osva/adapters-credential-crypto";
import {
  createDatabase,
  migrateDatabase,
  PostgresManagedCredentialRepository,
  PostgresSecurityAuditEventRepository,
  PostgresWorkspaceRepository,
  type Database,
} from "@osva/db";
import {
  ManagedCredentialApplication,
  ResolveManagedProviderCredential,
  Workspace,
  type ControlPlaneScope,
} from "@osva/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  resetStage0Tables,
  startPostgresForTests,
  stopPostgresForTests,
  type PostgresTestContext,
} from "../../../../packages/db/test/integration/postgres-harness.js";

const SECRET = "sk-db-managed-plaintext";
const WORKSPACE_ID = "workspace-mcred-1" as WorkspaceId;
const NOW = new Date("2026-01-15T12:00:00.000Z");

function adminScope(): ControlPlaneScope {
  return {
    principal: {
      subjectId: "test-api-key" as ApiKeyId,
      workspaceId: WORKSPACE_ID,
      role: COMMUNITY_EDITION_ROLES.ADMIN,
      authenticationMethod: AUTHENTICATION_METHODS.API_KEY,
    },
  };
}

describe("PostgreSQL managed credentials", () => {
  let context: PostgresTestContext;
  let database: Database;

  beforeAll(async () => {
    context = await startPostgresForTests();
    database = createDatabase({
      connectionString: context.connectionString,
      max: 5,
      connectTimeoutSeconds: 10,
    });
    await migrateDatabase(database);
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
    if (context) {
      await stopPostgresForTests(context);
    }
  });

  beforeEach(async () => {
    await resetStage0Tables(database);
  });

  it("persists ciphertext without the plaintext and decrypts the pinned version", async () => {
    const workspaces = new PostgresWorkspaceRepository(database);
    await workspaces.save(
      Workspace.create({
        id: WORKSPACE_ID,
        name: "Managed",
        createdAt: NOW,
      }),
    );
    const credentials = new PostgresManagedCredentialRepository(database);
    const audits = new PostgresSecurityAuditEventRepository(database);
    const encryptor = new AesGcmCredentialEncryptor({
      keyId: "local-1",
      key: randomBytes(32),
    });
    let next = 0;
    const application = new ManagedCredentialApplication({
      credentials,
      encryptor,
      securityAuditEvents: audits,
      clock: { now: () => NOW },
      ids: { createId: () => `mcred-${String((next += 1))}` },
    });
    const resolver = new ResolveManagedProviderCredential({
      credentials,
      encryptor,
      securityAuditEvents: audits,
      clock: { now: () => NOW },
      ids: { createId: () => `audit-${String((next += 1))}` },
    });

    const created = await application.create(adminScope(), {
      name: "OpenAI",
      purpose: "PROVIDER_API_KEY",
      provider: "OPENAI",
      secret: SECRET,
      idempotencyKey: "create-1",
    });
    const replay = await application.create(adminScope(), {
      name: "OpenAI",
      purpose: "PROVIDER_API_KEY",
      provider: "OPENAI",
      secret: SECRET,
      idempotencyKey: "create-1",
    });
    expect(replay.outcome).toBe("replay");
    expect(replay.credential.id).toBe(created.credential.id);

    const stored = await credentials.findVersion(
      WORKSPACE_ID,
      created.credential.id,
      created.version.id,
    );
    expect(stored?.version.ciphertext.toString("utf8")).not.toContain(SECRET);
    expect(JSON.stringify(created)).not.toContain(SECRET);

    await expect(
      resolver.resolve({
        workspaceId: WORKSPACE_ID,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe(SECRET);
  });

  it("keeps one credential when two creates share an idempotency key", async () => {
    const workspaces = new PostgresWorkspaceRepository(database);
    await workspaces.save(
      Workspace.create({
        id: WORKSPACE_ID,
        name: "Managed",
        createdAt: NOW,
      }),
    );
    const credentials = new PostgresManagedCredentialRepository(database);
    let next = 0;
    const application = new ManagedCredentialApplication({
      credentials,
      encryptor: new AesGcmCredentialEncryptor({
        keyId: "local-1",
        key: randomBytes(32),
      }),
      securityAuditEvents: new PostgresSecurityAuditEventRepository(database),
      clock: { now: () => NOW },
      ids: { createId: () => `mcred-race-${String((next += 1))}` },
    });
    const command = {
      name: "Race",
      purpose: "PROVIDER_API_KEY" as const,
      provider: "OPENAI" as const,
      secret: SECRET,
      idempotencyKey: "race-1",
    };
    const results = await Promise.allSettled([
      application.create(adminScope(), command),
      application.create(adminScope(), command),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(String(result.reason)).not.toContain(SECRET);
      }
    }
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    expect(await credentials.listByWorkspaceId(WORKSPACE_ID)).toHaveLength(1);
  });
});
