import type {
  AgentId,
  AgentVersionId,
  ModelProfileId,
  ModelProfileVersionId,
  ModelProviderConnectionId,
  ModelProviderConnectionVersionId,
  RunId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { managedSecretReference } from "@osva-ai/contracts";
import {
  Agent,
  EffectiveRunBindings,
  ModelProfile,
  ModelProfileNotFoundError,
  ModelProviderConnection,
  ModelResourceArchivedError,
  ModelResourceDeletionBlockedError,
  Run,
  Workspace,
} from "@osva/domain";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDatabase, type Database } from "../../src/database.js";
import { migrateDatabase } from "../../src/migrate.js";
import { PostgresAgentRepository } from "../../src/repositories/postgres-agent-repository.js";
import { PostgresModelProfileRepository } from "../../src/repositories/postgres-model-profile-repository.js";
import { PostgresModelProviderConnectionRepository } from "../../src/repositories/postgres-model-provider-connection-repository.js";
import { PostgresModelResourceLifecycle } from "../../src/repositories/postgres-model-resource-lifecycle.js";
import { PostgresRunRepository } from "../../src/repositories/postgres-run-repository.js";
import { PostgresWorkspaceRepository } from "../../src/repositories/postgres-workspace-repository.js";
import { managedCredentials } from "../../src/schema/managed-credentials.js";
import { modelProfileVersions } from "../../src/schema/model-profile-versions.js";
import { createManifest, NOW } from "./fixtures.js";
import {
  resetStage0Tables,
  startPostgresForTests,
  stopPostgresForTests,
  type PostgresTestContext,
} from "./postgres-harness.js";

const WORKSPACE = "ws_lifecycle" as WorkspaceId;
const OTHER_WORKSPACE = "ws_lifecycle_other" as WorkspaceId;

describe("PostgreSQL model resource lifecycle", () => {
  let context: PostgresTestContext;
  let database: Database;
  let workspaces: PostgresWorkspaceRepository;
  let profiles: PostgresModelProfileRepository;
  let connections: PostgresModelProviderConnectionRepository;
  let agents: PostgresAgentRepository;
  let runs: PostgresRunRepository;
  let lifecycle: PostgresModelResourceLifecycle;

  beforeAll(async () => {
    context = await startPostgresForTests();
    database = createDatabase({
      connectionString: context.connectionString,
      max: 5,
      connectTimeoutSeconds: 10,
    });
    await migrateDatabase(database);
    workspaces = new PostgresWorkspaceRepository(database);
    profiles = new PostgresModelProfileRepository(database);
    connections = new PostgresModelProviderConnectionRepository(database);
    agents = new PostgresAgentRepository(database);
    runs = new PostgresRunRepository(database);
    lifecycle = new PostgresModelResourceLifecycle(database);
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
    await workspaces.save(
      Workspace.create({ id: WORKSPACE, name: "Lifecycle", createdAt: NOW }),
    );
    await workspaces.save(
      Workspace.create({
        id: OTHER_WORKSPACE,
        name: "Other",
        createdAt: NOW,
      }),
    );
  });

  it("deletes an unused model, including one with no versions", async () => {
    const incomplete = ModelProfile.create({
      id: "mp_incomplete" as ModelProfileId,
      workspaceId: WORKSPACE,
      key: "incomplete",
      name: "Incomplete",
      createdAt: NOW,
    });
    await profiles.saveModelProfile(incomplete);
    await lifecycle.deleteModelProfile({
      workspaceId: WORKSPACE,
      modelProfileId: incomplete.id,
      name: incomplete.name,
    });

    const unused = await saveProfile("unused");
    await lifecycle.deleteModelProfile({
      workspaceId: WORKSPACE,
      modelProfileId: unused.profile.id,
      name: unused.profile.name,
    });
    await expect(
      profiles.findModelProfileByWorkspaceAndId(WORKSPACE, unused.profile.id),
    ).resolves.toBeNull();
    await expect(
      profiles.findModelProfileByWorkspaceAndId(WORKSPACE, incomplete.id),
    ).resolves.toBeNull();
  });

  it("rejects deletion when a draft or published agent version references the model", async () => {
    const used = await saveProfile("used");
    await agents.saveAgent(
      Agent.create({
        id: "agent_used" as AgentId,
        workspaceId: WORKSPACE,
        key: "used-agent",
        name: "Used agent",
        createdAt: NOW,
      }),
    );
    await agents.appendAgentVersion({
      id: "agent_version_used" as AgentVersionId,
      agentId: "agent_used" as AgentId,
      manifest: manifestReferencing(used.version.id),
      createdAt: NOW,
    });

    await expect(
      lifecycle.deleteModelProfile({
        workspaceId: WORKSPACE,
        modelProfileId: used.profile.id,
        name: used.profile.name,
      }),
    ).rejects.toBeInstanceOf(ModelResourceDeletionBlockedError);
    const report = await lifecycle.inspectModelProfile(
      WORKSPACE,
      used.profile.id,
    );
    expect(report.complete).toBe(true);
    expect(report.currentCount).toBeGreaterThan(0);
    expect(report.deletable).toBe(false);
    expect(report.samples.some((sample) => sample.kind === "agent")).toBe(true);
  });

  it("keeps a model referenced by run history and still accepts a run after archive", async () => {
    const saved = await saveProfile("history");
    await agents.saveAgent(
      Agent.create({
        id: "agent_history" as AgentId,
        workspaceId: WORKSPACE,
        key: "history-agent",
        name: "History agent",
        createdAt: NOW,
      }),
    );
    const agentVersion = await agents.appendAgentVersion({
      id: "agent_version_history" as AgentVersionId,
      agentId: "agent_history" as AgentId,
      manifest: manifestReferencing(saved.version.id),
      createdAt: NOW,
    });
    await saveHistoryRun("run_history", agentVersion.id, saved.version.id);

    const archived = saved.profile.withLifecycle("ARCHIVED", NOW);
    await profiles.saveModelProfile(archived);
    await expect(
      profiles.appendModelProfileVersion({
        id: "mpv_history_next" as ModelProfileVersionId,
        modelProfileId: saved.profile.id,
        provider: "OPENAI",
        model: "gpt-4o-mini",
        createdAt: NOW,
      }),
    ).rejects.toBeInstanceOf(ModelResourceArchivedError);
    await expect(
      agents.appendAgentVersion({
        id: "agent_version_history_next" as AgentVersionId,
        agentId: "agent_history" as AgentId,
        manifest: manifestReferencing(saved.version.id),
        createdAt: NOW,
      }),
    ).rejects.toBeInstanceOf(ModelResourceArchivedError);
    await saveHistoryRun(
      "run_after_archive",
      agentVersion.id,
      saved.version.id,
    );
    await expect(
      lifecycle.deleteModelProfile({
        workspaceId: WORKSPACE,
        modelProfileId: saved.profile.id,
        name: saved.profile.name,
      }),
    ).rejects.toBeInstanceOf(ModelResourceDeletionBlockedError);
    const stored = await agents.findAgentVersionById(agentVersion.id);
    expect(stored?.manifest).toMatchObject({
      models: { default: { modelProfileVersionId: saved.version.id } },
    });

    await profiles.saveModelProfile(archived.withLifecycle("ACTIVE", NOW));
    const restored = await profiles.findModelProfileByWorkspaceAndId(
      WORKSPACE,
      saved.profile.id,
    );
    expect(restored?.status).toBe("ACTIVE");
  });

  it("rejects provider deletion while a model version references it and keeps the credential", async () => {
    const connection = ModelProviderConnection.create({
      id: "conn_used" as ModelProviderConnectionId,
      workspaceId: WORKSPACE,
      key: "openai",
      name: "OpenAI",
      provider: "OPENAI",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await connections.saveConnection(connection);
    const connectionVersion = await connections.appendConnectionVersion({
      id: "conn_used_v1" as ModelProviderConnectionVersionId,
      connectionId: connection.id,
      credentialRef: managedSecretReference({
        credentialId: "cred_kept",
        credentialVersionId: "cred_kept_v1",
      }),
      createdAt: NOW,
    });
    await database.db.insert(managedCredentials).values({
      id: "cred_kept",
      workspaceId: WORKSPACE,
      name: "OpenAI key",
      purpose: "PROVIDER_API_KEY",
      provider: "OPENAI",
      status: "ACTIVE",
      allowsCustomEndpoints: false,
      currentVersion: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const profile = ModelProfile.create({
      id: "mp_bound" as ModelProfileId,
      workspaceId: WORKSPACE,
      key: "bound",
      name: "Bound",
      createdAt: NOW,
    });
    await profiles.saveModelProfile(profile);
    await profiles.appendModelProfileVersion({
      id: "mpv_bound" as ModelProfileVersionId,
      modelProfileId: profile.id,
      provider: "OPENAI",
      model: "gpt-4o",
      modelProviderConnectionVersionId: connectionVersion.id,
      createdAt: NOW,
    });

    const report = await lifecycle.inspectConnection(WORKSPACE, connection.id);
    expect(report.currentCount).toBeGreaterThan(0);
    expect(report.retainedCredentials[0]?.unusedAfterDeletion).toBe(true);
    await expect(
      lifecycle.deleteConnection({
        workspaceId: WORKSPACE,
        connectionId: connection.id,
        name: connection.name,
      }),
    ).rejects.toBeInstanceOf(ModelResourceDeletionBlockedError);

    await connections.saveConnection(connection.withLifecycle("ARCHIVED", NOW));
    await expect(
      connections.appendConnectionVersion({
        id: "conn_used_v2" as ModelProviderConnectionVersionId,
        connectionId: connection.id,
        createdAt: NOW,
      }),
    ).rejects.toBeInstanceOf(ModelResourceArchivedError);

    await database.db
      .delete(modelProfileVersions)
      .where(eq(modelProfileVersions.modelProfileId, profile.id));
    await lifecycle.deleteConnection({
      workspaceId: WORKSPACE,
      connectionId: connection.id,
      name: connection.name,
    });
    const [credential] = await database.db
      .select()
      .from(managedCredentials)
      .where(eq(managedCredentials.id, "cred_kept"));
    expect(credential?.status).toBe("ACTIVE");
  });

  it("does not delete a model for another workspace", async () => {
    const saved = await saveProfile("cross");
    await expect(
      lifecycle.deleteModelProfile({
        workspaceId: OTHER_WORKSPACE,
        modelProfileId: saved.profile.id,
        name: saved.profile.name,
      }),
    ).rejects.toBeInstanceOf(ModelProfileNotFoundError);
    await expect(
      profiles.findModelProfileByWorkspaceAndId(WORKSPACE, saved.profile.id),
    ).resolves.not.toBeNull();
  });

  it("rejects deletion when an agent version is committed while delete waits", async () => {
    const saved = await saveProfile("race");
    await agents.saveAgent(
      Agent.create({
        id: "agent_race" as AgentId,
        workspaceId: WORKSPACE,
        key: "race-agent",
        name: "Race agent",
        createdAt: NOW,
      }),
    );
    const sql = postgres(context.connectionString, { max: 1 });
    let release!: () => void;
    const locked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holding = sql.begin(async (tx) => {
      const ids = [saved.profile.id, saved.version.id].sort();
      for (const id of ids) {
        await tx`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
      }
      release();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx`
        insert into agent_versions (id, agent_id, version, manifest, created_at)
        values (
          ${"agent_version_race"},
          ${"agent_race"},
          ${1},
          ${tx.json(JSON.parse(JSON.stringify(manifestReferencing(saved.version.id))))},
          ${NOW}
        )
      `;
    });
    await locked;
    await expect(
      lifecycle.deleteModelProfile({
        workspaceId: WORKSPACE,
        modelProfileId: saved.profile.id,
        name: saved.profile.name,
      }),
    ).rejects.toBeInstanceOf(ModelResourceDeletionBlockedError);
    await holding;
    await sql.end();
  });

  async function saveProfile(label: string) {
    const profile = ModelProfile.create({
      id: `mp_${label}` as ModelProfileId,
      workspaceId: WORKSPACE,
      key: label,
      name: label,
      createdAt: NOW,
    });
    await profiles.saveModelProfile(profile);
    const version = await profiles.appendModelProfileVersion({
      id: `mpv_${label}` as ModelProfileVersionId,
      modelProfileId: profile.id,
      provider: "OPENAI",
      model: "gpt-4o",
      createdAt: NOW,
    });
    return { profile, version };
  }

  async function saveHistoryRun(
    id: string,
    agentVersionId: AgentVersionId,
    modelProfileVersionId: ModelProfileVersionId,
  ) {
    await runs.saveRun(
      Run.create({
        id: id as RunId,
        workspaceId: WORKSPACE,
        agentId: "agent_history" as AgentId,
        input: { prompt: "hello" },
        effectiveBindings: EffectiveRunBindings.create({
          agentVersionId,
          modelProfileVersionBindings: { default: modelProfileVersionId },
          toolVersionBindings: {},
          memoryNamespaceBindings: {},
          knowledgeIndexBindings: {},
        }),
        createdAt: NOW,
      }),
    );
  }
});

function manifestReferencing(modelProfileVersionId: ModelProfileVersionId) {
  return createManifest({
    capabilities: { model: true, tools: [] },
    models: { default: { modelProfileVersionId } },
  });
}
