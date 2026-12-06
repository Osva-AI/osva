import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@osva/db";

import {
  assertNoSentinelLeak,
  consoleJson,
  M12_3_CREDENTIAL_MASTER_KEY_B64,
  resetM12_3Data,
  startM12_3HumanConsoleStack,
  startM12_3Infra,
  stopM12_3Infra,
  waitForRunSucceeded,
  type M12_3Stack,
} from "./m12-3-harness.js";
import type { PostgresTestContext } from "../../../../packages/db/test/integration/postgres-harness.js";
import type { ValkeyTestContext } from "../../../../adapters/bullmq/test/integration/valkey-harness.js";
import {
  attachStabilizationPageDiagnostics,
  captureStabilizationEvidence,
  closeModelsDeleteDialog,
  closeRowMenuWithEscape,
  expectBlockedModelsDeleteDialog,
  launchStabilizationChromium,
  loginStabilizationOperator,
  openRowMoreMenu,
  selectProviderModelCombobox,
  STABILIZATION_EVIDENCE_DIR,
} from "./models-workflow-stabilization-browser-helpers.js";

async function seedManagedOpenAiConnection(
  stack: M12_3Stack,
  options?: {
    readonly connectionKey?: string;
    readonly connectionName?: string;
  },
): Promise<{
  readonly connectionId: string;
  readonly connectionVersionId: string;
  readonly credentialId: string;
  readonly credentialVersionId: string;
}> {
  const managed = await consoleJson(
    stack,
    stack.workspaceA,
    "/api/v1/managed-credentials",
    {
      method: "POST",
      body: {
        name: "Stabilization OpenAI key",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: `sk-stabilization-${randomUUID()}`,
        idempotencyKey: randomUUID(),
        allowsCustomEndpoints: true,
        approvedCustomEndpoint: stack.fakeOpenAI.origin,
      },
    },
  );
  expect(managed.status).toBe(201);
  assertNoSentinelLeak(managed.text);
  const credentialId = (managed.body as { credential: { id: string } })
    .credential.id;
  const credentialVersionId = (managed.body as { version: { id: string } })
    .version.id;

  const connection = await consoleJson(
    stack,
    stack.workspaceA,
    "/api/v1/model-provider-connections",
    {
      method: "POST",
      body: {
        key: options?.connectionKey ?? `conn-${randomUUID().slice(0, 8)}`,
        name: options?.connectionName ?? "Stabilization OpenAI",
        provider: "OPENAI",
      },
    },
  );
  expect(connection.status).toBe(201);
  const connectionId = (connection.body as { id: string }).id;

  const version = await consoleJson(
    stack,
    stack.workspaceA,
    `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
    {
      method: "POST",
      body: {
        endpoint: {
          baseUrl: stack.fakeOpenAI.origin,
          allowPrivateNetworks: true,
          authorizeCredentialUse: true,
        },
        credentialRef: {
          key: "managed",
          source: "managed",
          credentialId,
          credentialVersionId,
        },
      },
    },
  );
  expect(version.status).toBe(201);
  const connectionVersionId = (version.body as { id: string }).id;
  return {
    connectionId,
    connectionVersionId,
    credentialId,
    credentialVersionId,
  };
}

describe("Models workflow stabilization (M12.3 stack)", () => {
  let postgres: PostgresTestContext;
  let valkey: ValkeyTestContext;
  let database: Database;

  beforeAll(async () => {
    mkdirSync(STABILIZATION_EVIDENCE_DIR, { recursive: true });
    ({ postgres, valkey, database } = await startM12_3Infra());
  }, 180_000);

  afterAll(async () => {
    await stopM12_3Infra(database, postgres, valkey);
  });

  beforeEach(async () => {
    await resetM12_3Data(database);
  });

  async function openStack(): Promise<M12_3Stack> {
    return startM12_3HumanConsoleStack({
      database,
      databaseUrl: postgres.connectionString,
      valkeyUrl: valkey.url,
    });
  }

  it("journey A (API): managed setup, discovery, model verify", async () => {
    const stack = await openStack();
    try {
      const { connectionId, connectionVersionId } =
        await seedManagedOpenAiConnection(stack);

      const models = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/models`,
      );
      expect(models.status).toBe(200);
      assertNoSentinelLeak(models.text);
      const catalog = models.body as {
        models: Array<{ id: string }>;
        inferenceVerified?: boolean;
      };
      expect(catalog.models.map((entry) => entry.id)).toContain(
        "gpt-stabilization-a",
      );
      expect(catalog.inferenceVerified).toBe(false);

      const testModel = "gpt-stabilization-a";
      const test = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        { method: "POST", body: { model: testModel } },
      );
      expect(test.status).toBe(200);
      expect((test.body as { status?: string }).status).toBe("READY");

      const versionsAfter = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
      );
      expect(versionsAfter.status).toBe(200);
      const latest = (
        versionsAfter.body as {
          versions: Array<{
            id: string;
            verification?: { outcome: string; kind: string };
          }>;
        }
      ).versions.find((v) => v.id === connectionVersionId);
      expect(latest?.verification?.outcome).toBe("READY");
      expect(latest?.verification?.kind).toBe("INFERENCE");

      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "stab-a", name: "Stabilization A" },
        },
      );
      expect(profile.status).toBe(201);
      const profileId = (profile.body as { id: string }).id;

      const mpv = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: testModel,
            modelProviderConnectionVersionId: connectionVersionId,
          },
        },
      );
      expect(mpv.status).toBe(201);
      const mpvId = (mpv.body as { id: string }).id;

      const profileTest = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        {
          method: "POST",
          body: { modelProfileVersionId: mpvId },
        },
      );
      expect(profileTest.status).toBe(200);

      const profileVersions = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
      );
      const saved = (
        profileVersions.body as {
          versions: Array<{
            id: string;
            verification?: {
              outcome: string;
              appliesToCurrentBinding: boolean;
            };
          }>;
        }
      ).versions.find((v) => v.id === mpvId);
      expect(saved?.verification?.outcome).toBe("READY");
      expect(saved?.verification?.appliesToCurrentBinding).toBe(true);
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("journey B (API): failed verification persists and recovery", async () => {
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const {
        connectionId,
        connectionVersionId,
        credentialId,
        credentialVersionId,
      } = seeded;

      const ok = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        { method: "POST", body: { model: "gpt-stabilization-ok" } },
      );
      expect((ok.body as { status?: string }).status).toBe("READY");

      const revoked = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/managed-credentials/${encodeURIComponent(credentialId)}/versions/${encodeURIComponent(credentialVersionId)}/revoke`,
        { method: "POST", body: {} },
      );
      expect(revoked.status).toBe(200);

      const fail = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        { method: "POST", body: { model: "gpt-stabilization-ok" } },
      );
      expect(fail.status).toBe(200);
      expect((fail.body as { status?: string }).status).not.toBe("READY");

      const versionsFailed = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
      );
      expect(versionsFailed.status).toBe(200);
      const failedVerification = (
        versionsFailed.body as {
          versions: Array<{ id: string; verification?: { outcome: string } }>;
        }
      ).versions?.find((row) => row.id === connectionVersionId)?.verification;
      expect(failedVerification?.outcome).toBe("FAILED");

      const rotated = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/managed-credentials/${encodeURIComponent(credentialId)}/versions`,
        {
          method: "POST",
          body: {
            secret: `sk-stabilization-${randomUUID()}`,
            idempotencyKey: randomUUID(),
            allowsCustomEndpoints: true,
            approvedCustomEndpoint: stack.fakeOpenAI.origin,
          },
        },
      );
      expect(rotated.status).toBe(201);
      const newCredentialVersionId = (
        rotated.body as { version: { id: string } }
      ).version.id;

      const appended = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions`,
        {
          method: "POST",
          body: {
            endpoint: {
              baseUrl: stack.fakeOpenAI.origin,
              allowPrivateNetworks: true,
              authorizeCredentialUse: true,
            },
            credentialRef: {
              key: "managed",
              source: "managed",
              credentialId,
              credentialVersionId: newCredentialVersionId,
            },
          },
        },
      );
      expect(appended.status).toBe(201);
      const newConnectionVersionId = (appended.body as { id: string }).id;

      const retry = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(newConnectionVersionId)}/test`,
        { method: "POST", body: { model: "gpt-stabilization-retry" } },
      );
      expect((retry.body as { status?: string }).status).toBe("READY");
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("journey D (API): new model version is not verified until tested", async () => {
    const stack = await openStack();
    try {
      const { connectionId, connectionVersionId } =
        await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "stab-d", name: "Stabilization D" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      const v1 = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-d-1",
            modelProviderConnectionVersionId: connectionVersionId,
          },
        },
      );
      const v1Id = (v1.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(connectionId)}/versions/${encodeURIComponent(connectionVersionId)}/test`,
        { method: "POST", body: { modelProfileVersionId: v1Id } },
      );

      const v2 = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-d-2",
            modelProviderConnectionVersionId: connectionVersionId,
          },
        },
      );
      const v2Id = (v2.body as { id: string }).id;

      const list = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
      );
      expect(list.status).toBe(200);
      const versionRows = (
        list.body as {
          versions: Array<{
            id: string;
            verification?: {
              outcome?: string;
              appliesToCurrentBinding?: boolean;
            };
          }>;
        }
      ).versions;
      const v2Row = versionRows.find((row) => row.id === v2Id);
      expect(
        v2Row?.verification === undefined ||
          v2Row.verification.appliesToCurrentBinding === false,
      ).toBe(true);
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("journey H (API): credential rotation adds version on same credential id", async () => {
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const rotated = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/managed-credentials/${encodeURIComponent(seeded.credentialId)}/versions`,
        {
          method: "POST",
          body: {
            secret: `sk-rotated-${randomUUID()}`,
            idempotencyKey: randomUUID(),
          },
        },
      );
      expect(rotated.status).toBe(201);
      expect(
        (rotated.body as { credential: { id: string } }).credential.id,
      ).toBe(seeded.credentialId);
      expect((rotated.body as { version: { id: string } }).version.id).not.toBe(
        seeded.credentialVersionId,
      );
    } finally {
      await stack.close();
    }
  }, 120_000);

  it("journey E (API): agent run succeeds with managed credentials", async () => {
    const stack = await openStack();
    try {
      const { connectionVersionId } = await seedManagedOpenAiConnection(stack);
      const testModel = "gpt-stab-agent";
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "agent-model", name: "Agent model" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      const mpv = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: testModel,
            modelProviderConnectionVersionId: connectionVersionId,
          },
        },
      );
      const modelProfileVersionId = (mpv.body as { id: string }).id;
      const integrity = await stack.copyAgentFixture("model-text-agent.ts");
      const agent = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/agents",
        {
          method: "POST",
          body: { key: "stab-agent", name: "Stab agent" },
        },
      );
      const agentId = (agent.body as { id: string }).id;
      const agentVersion = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/agents/${encodeURIComponent(agentId)}/versions`,
        {
          method: "POST",
          body: {
            manifest: {
              schemaVersion: "1",
              key: "stab-agent",
              name: "Stab agent",
              runtime: {
                type: "TRUSTED_TYPESCRIPT",
                entrypoint: "model-text-agent.ts",
                integrity,
              },
              input: { schema: {} },
              output: { schema: {} },
              execution: { timeoutMs: 30_000, maxAttempts: 1 },
              capabilities: { model: true, tools: [] },
              models: { primary: { modelProfileVersionId } },
            },
          },
        },
      );
      expect(agentVersion.status).toBe(201);
      const agentVersionId = (agentVersion.body as { id: string }).id;
      const run = await consoleJson(stack, stack.workspaceA, "/api/v1/runs", {
        method: "POST",
        body: { agentId, agentVersionId, input: {} },
      });
      expect(run.status).toBe(201);
      const runId = (run.body as { run: { id: string } }).run.id;
      await waitForRunSucceeded(stack, stack.workspaceA, runId);
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("journey G (API): delete blocked when model profile is referenced", async () => {
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "api-used", name: "API Used" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      const mpv = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-stab-agent",
            modelProviderConnectionVersionId: seeded.connectionVersionId,
          },
        },
      );
      const modelProfileVersionId = (mpv.body as { id: string }).id;
      const integrity = await stack.copyAgentFixture("model-text-agent.ts");
      const agent = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/agents",
        {
          method: "POST",
          body: { key: "api-block", name: "API Block" },
        },
      );
      const agentId = (agent.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/agents/${encodeURIComponent(agentId)}/versions`,
        {
          method: "POST",
          body: {
            manifest: {
              schemaVersion: "1",
              key: "api-block",
              name: "API Block",
              runtime: {
                type: "TRUSTED_TYPESCRIPT",
                entrypoint: "model-text-agent.ts",
                integrity,
              },
              input: { schema: {} },
              output: { schema: {} },
              execution: { timeoutMs: 30_000, maxAttempts: 1 },
              capabilities: { model: true, tools: [] },
              models: { primary: { modelProfileVersionId } },
            },
          },
        },
      );

      const blocked = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}`,
        { method: "DELETE" },
      );
      expect(blocked.status).toBe(409);
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("uses deterministic credential master key in stack", () => {
    expect(M12_3_CREDENTIAL_MASTER_KEY_B64.length).toBeGreaterThan(40);
  });
});

describe("Models workflow stabilization — browser (Playwright + M12.3 stack)", () => {
  let postgres: PostgresTestContext;
  let valkey: ValkeyTestContext;
  let database: Database;

  beforeAll(async () => {
    mkdirSync(STABILIZATION_EVIDENCE_DIR, { recursive: true });
    ({ postgres, valkey, database } = await startM12_3Infra());
  }, 180_000);

  afterAll(async () => {
    await stopM12_3Infra(database, postgres, valkey);
  });

  beforeEach(async () => {
    await resetM12_3Data(database);
  });

  async function openStack(): Promise<M12_3Stack> {
    return startM12_3HumanConsoleStack({
      database,
      databaseUrl: postgres.connectionString,
      valkeyUrl: valkey.url,
    });
  }

  it("journey C (browser): resume incomplete setup by profile id without duplicates", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const dupA = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "dup-a", name: "Same Label" },
        },
      );
      const dupB = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "dup-b", name: "Same Label" },
        },
      );
      expect(dupA.status).toBe(201);
      expect(dupB.status).toBe(201);
      const incomplete = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "partial-j", name: "Partial journey" },
        },
      );
      const profileId = (incomplete.body as { id: string }).id;

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(
          `${stack.consoleOrigin}/models?setup=1&profile=${encodeURIComponent(profileId)}`,
        );
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        await page.getByLabel("Close setup").click();
        await page.getByTestId("model-setup-dialog").waitFor({
          state: "hidden",
          timeout: 10_000,
        });
        await page.reload();
        await page.goto(
          `${stack.consoleOrigin}/models?profile=${encodeURIComponent(profileId)}`,
        );
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        const list = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        const profiles = (list.body as { modelProfiles: Array<{ id: string }> })
          .modelProfiles;
        expect(profiles.filter((p) => p.id === profileId)).toHaveLength(1);
        await captureStabilizationEvidence(page, "journey-c-setup-resume.png");
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 240_000);

  it("journey F (browser): rename, archive, restore and delete unused model", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const created = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "lifecycle-f", name: "Lifecycle F" },
        },
      );
      const profileId = (created.body as { id: string }).id;
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models`);
        await page.getByRole("heading", { name: "Models" }).waitFor({
          timeout: 30_000,
        });
        await openRowMoreMenu(page, 0);
        await page.getByRole("menuitem", { name: "Rename" }).click();
        await page.getByTestId("models-rename-dialog").waitFor();
        await page
          .getByTestId("models-rename-dialog")
          .locator("input")
          .fill("Lifecycle F Renamed");
        await page.getByRole("button", { name: "Save name" }).click();
        await page
          .getByRole("link", { name: "Lifecycle F Renamed" })
          .first()
          .waitFor();

        await openRowMoreMenu(page, 0);
        await page.getByRole("menuitem", { name: "Archive" }).click();
        await page.locator("#models-lifecycle-filter").selectOption("ARCHIVED");
        await page
          .getByRole("link", { name: "Lifecycle F Renamed" })
          .waitFor({ timeout: 30_000 });

        await openRowMoreMenu(page, 0);
        await page.getByRole("menuitem", { name: "Restore" }).click();
        await page.locator("#models-lifecycle-filter").selectOption("ACTIVE");

        await openRowMoreMenu(page, 0);
        await page.getByRole("menuitem", { name: "Delete" }).click();
        await page.getByTestId("models-delete-dialog").waitFor();
        await captureStabilizationEvidence(page, "journey-f-delete-dialog.png");
        await page.getByRole("button", { name: "Delete model" }).click();
        await page.getByTestId("models-delete-dialog").waitFor({
          state: "hidden",
          timeout: 30_000,
        });
        const list = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        const remaining = (
          list.body as { modelProfiles: Array<{ id: string }> }
        ).modelProfiles;
        expect(remaining.some((p) => p.id === profileId)).toBe(false);
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 240_000);

  it("journey G (browser): blocked delete shows dependencies", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "used-model", name: "Used Model" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      const mpv = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-stab-agent",
            modelProviderConnectionVersionId: seeded.connectionVersionId,
          },
        },
      );
      const modelProfileVersionId = (mpv.body as { id: string }).id;
      const integrity = await stack.copyAgentFixture("model-text-agent.ts");
      const agent = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/agents",
        {
          method: "POST",
          body: { key: "block-del", name: "Block Del" },
        },
      );
      const agentId = (agent.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/agents/${encodeURIComponent(agentId)}/versions`,
        {
          method: "POST",
          body: {
            manifest: {
              schemaVersion: "1",
              key: "block-del",
              name: "Block Del",
              runtime: {
                type: "TRUSTED_TYPESCRIPT",
                entrypoint: "model-text-agent.ts",
                integrity,
              },
              input: { schema: {} },
              output: { schema: {} },
              execution: { timeoutMs: 30_000, maxAttempts: 1 },
              capabilities: { model: true, tools: [] },
              models: { primary: { modelProfileVersionId } },
            },
          },
        },
      );

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models/${profileId}`);
        await page.getByTestId("models-profile-detail-page").waitFor({
          timeout: 30_000,
        });
        await page.getByRole("button", { name: "More actions" }).click();
        await page.getByRole("menu").waitFor({ state: "visible" });
        await page.getByRole("menuitem", { name: "Delete" }).click();
        const depsBefore = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-profiles/${encodeURIComponent(profileId)}/dependencies`,
        );
        expect(depsBefore.status).toBe(200);
        const depReport = depsBefore.body as {
          currentCount: number;
          historicalCount: number;
          deletable: boolean;
          samples: Array<{ kind: string; label?: string }>;
        };
        expect(depReport.deletable).toBe(false);
        expect(depReport.currentCount).toBeGreaterThan(0);

        await expectBlockedModelsDeleteDialog(page, "model");
        const blockedDialog = page.getByTestId("models-delete-dialog");
        await expect
          .poll(
            async () =>
              (await blockedDialog
                .locator(".models-confirmation-count")
                .first()
                .textContent()) ?? "",
            { timeout: 15_000 },
          )
          .toContain(String(depReport.currentCount));
        await blockedDialog
          .getByRole("link")
          .filter({ hasText: /Block Del/i })
          .waitFor({ timeout: 15_000 });
        await captureStabilizationEvidence(
          page,
          "journey-g-blocked-delete.png",
        );
        await closeModelsDeleteDialog(page);
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey B (browser): failed status survives reload and retest recovers", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "browser-b", name: "Browser B" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-stabilization-ok",
            modelProviderConnectionVersionId: seeded.connectionVersionId,
          },
        },
      );
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions/${encodeURIComponent(seeded.connectionVersionId)}/test`,
        { method: "POST", body: { model: "gpt-stabilization-ok" } },
      );
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/managed-credentials/${encodeURIComponent(seeded.credentialId)}/versions/${encodeURIComponent(seeded.credentialVersionId)}/revoke`,
        { method: "POST", body: {} },
      );
      const mpvList = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
      );
      const mpvId = (mpvList.body as { versions: Array<{ id: string }> })
        .versions[0]!.id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions/${encodeURIComponent(seeded.connectionVersionId)}/test`,
        {
          method: "POST",
          body: { modelProfileVersionId: mpvId },
        },
      );

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models/${profileId}`);
        await page.getByTestId("models-profile-detail-page").waitFor({
          timeout: 30_000,
        });
        const failureLabel = page
          .getByText("Test failed")
          .or(page.getByText("Unavailable"));
        await failureLabel.first().waitFor({ timeout: 30_000 });
        await captureStabilizationEvidence(
          page,
          "journey-b-verification-failure.png",
        );
        await page.reload();
        await failureLabel.first().waitFor({ timeout: 30_000 });

        const rotated = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/managed-credentials/${encodeURIComponent(seeded.credentialId)}/versions`,
          {
            method: "POST",
            body: {
              secret: `sk-browser-b-${randomUUID()}`,
              idempotencyKey: randomUUID(),
              allowsCustomEndpoints: true,
              approvedCustomEndpoint: stack.fakeOpenAI.origin,
            },
          },
        );
        const newCredentialVersionId = (
          rotated.body as { version: { id: string } }
        ).version.id;
        const appended = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions`,
          {
            method: "POST",
            body: {
              endpoint: {
                baseUrl: stack.fakeOpenAI.origin,
                allowPrivateNetworks: true,
                authorizeCredentialUse: true,
              },
              credentialRef: {
                key: "managed",
                source: "managed",
                credentialId: seeded.credentialId,
                credentialVersionId: newCredentialVersionId,
              },
            },
          },
        );
        const newConnectionVersionId = (appended.body as { id: string }).id;
        const appendedMpv = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
          {
            method: "POST",
            body: {
              provider: "OPENAI",
              model: "gpt-stabilization-ok",
              modelProviderConnectionVersionId: newConnectionVersionId,
            },
          },
        );
        const newMpvId = (appendedMpv.body as { id: string }).id;
        const recovered = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions/${encodeURIComponent(newConnectionVersionId)}/test`,
          {
            method: "POST",
            body: { modelProfileVersionId: newMpvId },
          },
        );
        expect((recovered.body as { status?: string }).status).toBe("READY");

        await page.reload();
        await page
          .locator('.models-status-pill[data-status="ready"]')
          .waitFor({ timeout: 60_000 });
        await page
          .getByRole("button", { name: /^(Test|Retest) model$/ })
          .click();
        await page
          .locator('.models-status-pill[data-status="ready"]')
          .waitFor({ timeout: 120_000 });
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey D (browser): update dialog test-then-save marks new version verified", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "browser-d", name: "Browser D" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      const v1 = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-d-1",
            modelProviderConnectionVersionId: seeded.connectionVersionId,
          },
        },
      );
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions/${encodeURIComponent(seeded.connectionVersionId)}/test`,
        {
          method: "POST",
          body: { modelProfileVersionId: (v1.body as { id: string }).id },
        },
      );

      const versionsBefore = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
      );
      const versionCountBefore = (
        versionsBefore.body as { versions: unknown[] }
      ).versions.length;

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models/${profileId}`);
        await page
          .getByRole("button", { name: "Update configuration" })
          .click();
        await page.getByTestId("models-profile-update-dialog").waitFor();
        await selectProviderModelCombobox(page, "gpt-d-2");
        await page.getByRole("button", { name: "Test connection" }).click();
        await page.getByText("Model connection verified").waitFor({
          timeout: 120_000,
        });

        const afterDraftTest = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        );
        expect(
          (afterDraftTest.body as { versions: unknown[] }).versions.length,
        ).toBe(versionCountBefore);

        await page
          .getByRole("button", { name: "Save configuration" })
          .waitFor({ timeout: 120_000 });
        await page.getByRole("button", { name: "Save configuration" }).click();
        await page
          .getByText(/Connectivity verified for this version/i)
          .waitFor({ timeout: 120_000 });

        const afterSave = await consoleJson(
          stack,
          stack.workspaceA,
          `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        );
        const savedVersions = (
          afterSave.body as {
            versions: Array<{
              id: string;
              model: string;
              version: number;
              verification?: {
                outcome?: string;
                appliesToCurrentBinding?: boolean;
              };
            }>;
          }
        ).versions;
        expect(savedVersions.length).toBe(versionCountBefore + 1);
        const latest = savedVersions.reduce((best, row) =>
          row.version > best.version ? row : best,
        );
        expect(latest.model).toBe("gpt-d-2");
        expect(latest.verification?.outcome).toBe("READY");
        expect(latest.verification?.appliesToCurrentBinding).toBe(true);

        await captureStabilizationEvidence(page, "journey-d-update-dialog.png");
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey H (browser): API key rotation keeps prior model binding pinned", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const pinnedVersionId = seeded.connectionVersionId;
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "pinned-h", name: "Pinned H" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-stabilization-ok",
            modelProviderConnectionVersionId: pinnedVersionId,
          },
        },
      );

      const connectionVersionsBefore = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions`,
      );
      const connVersionCountBefore = (
        connectionVersionsBefore.body as { versions: unknown[] }
      ).versions.length;
      const priorConnVersion = (
        connectionVersionsBefore.body as {
          versions: Array<{
            id: string;
            endpoint?: { baseUrl?: string; allowPrivateNetworks?: boolean };
            credential?: {
              credentialId?: string;
              credentialVersionId?: string;
            };
          }>;
        }
      ).versions.find((row) => row.id === pinnedVersionId);
      expect(priorConnVersion?.endpoint?.baseUrl).toBe(stack.fakeOpenAI.origin);

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        const { pageErrors } = attachStabilizationPageDiagnostics(page);
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(
          `${stack.consoleOrigin}/models/connections/${seeded.connectionId}`,
        );
        await page
          .getByTestId("models-connection-detail-page")
          .waitFor({ timeout: 30_000 });
        expect(pageErrors).toEqual([]);
        await page.getByRole("button", { name: "Update connection" }).click();
        await page.getByTestId("models-connection-update-dialog").waitFor();
        await page.fill(
          "#connection-api-key",
          `sk-browser-rotated-${Date.now()}`,
        );
        await page.getByRole("button", { name: "Save new version" }).click();
        await page.getByTestId("models-connection-update-dialog").waitFor({
          state: "hidden",
          timeout: 30_000,
        });
        expect(pageErrors).toEqual([]);
      } finally {
        await browser.close();
      }

      const connectionVersionsAfter = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}/versions`,
      );
      const connRows = (
        connectionVersionsAfter.body as {
          versions: Array<{
            version: number;
            endpoint?: { baseUrl?: string; allowPrivateNetworks?: boolean };
            credential?: {
              credentialId?: string;
              credentialVersionId?: string;
            };
          }>;
        }
      ).versions;
      expect(connRows.length).toBe(connVersionCountBefore + 1);
      const latestConn = connRows.reduce((best, row) =>
        row.version > best.version ? row : best,
      );
      expect(latestConn.endpoint?.baseUrl).toBe(stack.fakeOpenAI.origin);
      expect(latestConn.endpoint?.allowPrivateNetworks).toBe(true);
      expect(latestConn.credential?.credentialId).toBe(seeded.credentialId);
      expect(latestConn.credential?.credentialVersionId).not.toBe(
        seeded.credentialVersionId,
      );
      const priorCredentialVersionId = seeded.credentialVersionId;
      expect(
        connRows.some(
          (row) =>
            row.credential?.credentialVersionId === priorCredentialVersionId,
        ),
      ).toBe(true);

      const versions = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
      );
      const bound = (
        versions.body as {
          versions: Array<{ modelProviderConnectionVersionId?: string }>;
        }
      ).versions[0]?.modelProviderConnectionVersionId;
      expect(bound).toBe(pinnedVersionId);
      const rotated = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/managed-credentials/${encodeURIComponent(seeded.credentialId)}/versions`,
        {
          method: "POST",
          body: {
            secret: `sk-api-rotated-${randomUUID()}`,
            idempotencyKey: randomUUID(),
            allowsCustomEndpoints: true,
            approvedCustomEndpoint: stack.fakeOpenAI.origin,
          },
        },
      );
      expect(
        (rotated.body as { credential: { id: string } }).credential.id,
      ).toBe(seeded.credentialId);
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey A (browser): managed credential provider setup wizard", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models?setup=1`);
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        const connKey = `browser-a-${randomUUID().slice(0, 8)}`;
        await page.fill("#setup-connection-name", "Browser managed OpenAI");
        await page.fill("#setup-api-key", `sk-browser-a-${randomUUID()}`);
        await page.getByText("Advanced settings").click();
        await page.fill("#setup-connection-endpoint", stack.fakeOpenAI.origin);
        await page
          .getByLabel("Allow private or loopback networks for this endpoint")
          .check();
        await page.fill("#setup-connection-key", connKey);
        await page.getByRole("button", { name: "Save & continue" }).click();
        await page.locator("#setup-profile-name").waitFor({ timeout: 60_000 });
        await page.fill("#setup-profile-name", "Browser managed model");
        const modelCombobox = page.getByRole("combobox", { name: "AI model" });
        await modelCombobox.waitFor({ timeout: 60_000 });
        await page
          .getByText("Loading models…")
          .waitFor({ state: "hidden", timeout: 120_000 })
          .catch(() => undefined);
        await modelCombobox.click();
        await modelCombobox.fill("gpt-stabilization-a");
        await modelCombobox.press("Enter");
        await page.getByRole("button", { name: "Save & continue" }).click();
        await page
          .getByRole("button", { name: "Finish without testing" })
          .waitFor({ timeout: 120_000 });
        await page.getByRole("button", { name: "Test connection" }).click();
        await page.getByText("Model connection verified").waitFor({
          timeout: 120_000,
        });
        await captureStabilizationEvidence(
          page,
          "journey-a-browser-managed-setup.png",
        );
        const connections = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-provider-connections",
        );
        const created = (
          connections.body as {
            connections: Array<{ key: string }>;
          }
        ).connections.find((c) => c.key === connKey);
        expect(created).toBeDefined();
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey G-connection (browser): blocked provider delete when a model depends", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const seeded = await seedManagedOpenAiConnection(stack);
      const profile = await consoleJson(
        stack,
        stack.workspaceA,
        "/api/v1/model-profiles",
        {
          method: "POST",
          body: { key: "blocks-conn", name: "Blocks connection delete" },
        },
      );
      const profileId = (profile.body as { id: string }).id;
      await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/versions`,
        {
          method: "POST",
          body: {
            provider: "OPENAI",
            model: "gpt-stab-agent",
            modelProviderConnectionVersionId: seeded.connectionVersionId,
          },
        },
      );

      const blockedApi = await consoleJson(
        stack,
        stack.workspaceA,
        `/api/v1/model-provider-connections/${encodeURIComponent(seeded.connectionId)}`,
        { method: "DELETE" },
      );
      expect(blockedApi.status).toBe(409);

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        const { pageErrors } = attachStabilizationPageDiagnostics(page);
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(
          `${stack.consoleOrigin}/models/connections/${seeded.connectionId}`,
        );
        await page
          .getByTestId("models-connection-detail-page")
          .waitFor({ timeout: 30_000 });
        expect(pageErrors).toEqual([]);
        await page.getByRole("button", { name: "More actions" }).click();
        await page.getByRole("menuitem", { name: "Delete" }).click();
        await expectBlockedModelsDeleteDialog(page, "connection");
        await captureStabilizationEvidence(
          page,
          "journey-g-connection-blocked-delete.png",
        );
        await closeModelsDeleteDialog(page);
        expect(pageErrors).toEqual([]);
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 240_000);

  it("journey J (browser): recover after partially persisted setup", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models?setup=1`);
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        const connKey = `partial-j-${randomUUID().slice(0, 8)}`;
        await page.fill("#setup-connection-name", "Partial persist conn");
        await page.fill("#setup-api-key", `sk-partial-j-${randomUUID()}`);
        await page.getByText("Advanced settings").click();
        await page.fill("#setup-connection-endpoint", stack.fakeOpenAI.origin);
        await page
          .getByLabel("Allow private or loopback networks for this endpoint")
          .check();
        await page.fill("#setup-connection-key", connKey);
        await page.getByRole("button", { name: "Save & continue" }).click();
        await page.locator("#setup-profile-name").waitFor({ timeout: 60_000 });
        const profileName = "Partial recovery model";
        await page.fill("#setup-profile-name", profileName);
        const modelCombobox = page.getByRole("combobox", { name: "AI model" });
        await modelCombobox.waitFor({ timeout: 60_000 });
        await page
          .getByText("Loading models…")
          .waitFor({ state: "hidden", timeout: 120_000 })
          .catch(() => undefined);
        await modelCombobox.click();
        await modelCombobox.fill("gpt-stabilization-a");
        await modelCombobox.press("Enter");
        await page.getByRole("button", { name: "Save & continue" }).click();
        await page
          .getByRole("button", { name: "Finish without testing" })
          .waitFor({ timeout: 120_000 });

        const listMid = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        const profileId = (
          listMid.body as {
            modelProfiles: Array<{ id: string; name: string }>;
          }
        ).modelProfiles.find((p) => p.name === profileName)?.id;
        expect(profileId).toBeDefined();
        const countMid = (listMid.body as { modelProfiles: unknown[] })
          .modelProfiles.length;

        await page.getByLabel("Close setup").click();
        await page.goto(
          `${stack.consoleOrigin}/models?profile=${encodeURIComponent(profileId!)}`,
        );
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        await expect
          .poll(() => page.locator("#setup-profile-name").inputValue(), {
            timeout: 30_000,
          })
          .toBe(profileName);
        await page.getByLabel("Close setup").click();

        const listAfter = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        expect(
          (listAfter.body as { modelProfiles: unknown[] }).modelProfiles.length,
        ).toBe(countMid);
        expect(
          (
            listAfter.body as {
              modelProfiles: Array<{ id: string; name: string }>;
            }
          ).modelProfiles.filter((p) => p.id === profileId),
        ).toHaveLength(1);
        await captureStabilizationEvidence(
          page,
          "journey-j-partial-recovery.png",
        );
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);

  it("journey J-cancel (browser): cancel setup dialog without duplicate profiles", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models?setup=1`);
        await page
          .getByTestId("model-setup-dialog")
          .waitFor({ timeout: 30_000 });
        await page.getByLabel("Close setup").click();
        const before = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        const countBefore = (before.body as { modelProfiles: unknown[] })
          .modelProfiles.length;
        await page.reload();
        await page.goto(`${stack.consoleOrigin}/models?setup=1`);
        await page.getByLabel("Close setup").click();
        const after = await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-profiles",
        );
        expect(
          (after.body as { modelProfiles: unknown[] }).modelProfiles.length,
        ).toBe(countBefore);
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 180_000);

  it("journey I (browser): overlays and lifecycle dialogs on Models and providers", async () => {
    const chromium = await launchStabilizationChromium();
    const stack = await openStack();
    try {
      for (let index = 0; index < 2; index += 1) {
        await consoleJson(stack, stack.workspaceA, "/api/v1/model-profiles", {
          method: "POST",
          body: {
            key: `overlay-${String(index)}`,
            name: `Overlay model ${String(index)}`,
          },
        });
        await consoleJson(
          stack,
          stack.workspaceA,
          "/api/v1/model-provider-connections",
          {
            method: "POST",
            body: {
              key: `prov-${String(index)}`,
              name: `Overlay provider ${String(index)}`,
              provider: "OPENAI",
            },
          },
        );
      }
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await loginStabilizationOperator(page, stack.consoleOrigin);
        await page.goto(`${stack.consoleOrigin}/models`);
        await page.getByRole("heading", { name: "Models" }).waitFor({
          timeout: 30_000,
        });
        const count = await page
          .getByRole("button", { name: "More actions" })
          .count();
        for (const index of [0, count - 1]) {
          await openRowMoreMenu(page, index);
          await page.getByRole("menuitem", { name: "Rename" }).click();
          await page.getByTestId("models-rename-dialog").waitFor();
          await page.getByRole("button", { name: "Cancel" }).click();
          await openRowMoreMenu(page, index);
          await page.getByRole("menuitem", { name: "Delete" }).click();
          const deleteDialog = page.getByTestId("models-delete-dialog");
          await deleteDialog.waitFor();
          await deleteDialog
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          await deleteDialog.waitFor({ state: "hidden", timeout: 30_000 });
          await closeRowMenuWithEscape(page);
        }
        await captureStabilizationEvidence(
          page,
          "journey-i-models-overlays.png",
        );

        await page.goto(`${stack.consoleOrigin}/models/connections`);
        await page.getByRole("heading", { name: "AI providers" }).waitFor({
          timeout: 30_000,
        });
        const provCount = await page
          .getByRole("button", { name: "More actions" })
          .count();
        for (const index of [0, provCount - 1]) {
          await openRowMoreMenu(page, index);
          await page.getByRole("menuitem", { name: "Rename" }).click();
          await page.getByTestId("models-rename-dialog").waitFor();
          await page.getByRole("button", { name: "Cancel" }).click();
          await openRowMoreMenu(page, index);
          await page.getByRole("menuitem", { name: "Delete" }).click();
          const deleteDialog = page.getByTestId("models-delete-dialog");
          await deleteDialog.waitFor();
          await deleteDialog
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          await deleteDialog.waitFor({ state: "hidden", timeout: 30_000 });
          await closeRowMenuWithEscape(page);
        }
        await captureStabilizationEvidence(
          page,
          "journey-i-providers-overlays.png",
        );
      } finally {
        await browser.close();
      }
    } finally {
      await stack.close();
    }
  }, 300_000);
});
