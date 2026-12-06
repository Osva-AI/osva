import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  installMockConsoleApi,
  startConsolePreviewServer,
} from "./m18-1a-browser-helpers.js";

async function applyThemePreference(
  page: import("playwright").Page,
  theme: "light" | "dark",
): Promise<void> {
  await page.addInitScript((resolved: "light" | "dark") => {
    localStorage.setItem("osva.console.themePreference", resolved);
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
  }, theme);
}

function mockWorkspacesForRole(role: string) {
  return [
    { workspaceId: "ws-admin", name: "Acme Admin", role },
    { workspaceId: "ws-dev", name: "Acme Build", role: "DEVELOPER" },
  ] as const;
}

function workspaceIdFromRoute(
  route: import("playwright").Route,
): string | undefined {
  const headers = route.request().headers();
  const raw = headers["x-osva-workspace-id"] ?? headers["X-Osva-Workspace-Id"];
  const trimmed = raw?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : undefined;
}

const EVIDENCE_DIR = path.join(
  process.cwd(),
  "artifacts",
  "ux-models-setup-browser",
);

type MockState = {
  connections: Array<{
    id: string;
    key: string;
    name: string;
    provider: string;
  }>;
  connectionVersions: Record<string, Array<{ id: string; version: number }>>;
  profiles: Array<{ id: string; key: string; name: string }>;
  profileVersions: Record<string, Array<{ id: string; version: number }>>;
  postCounts: Record<string, number>;
};

function createMockState(): MockState {
  return {
    connections: [],
    connectionVersions: {},
    profiles: [],
    profileVersions: {},
    postCounts: {},
  };
}

async function installModelsJourneyMocks(
  page: import("playwright").Page,
  state: MockState,
  options?: {
    readonly testFail?: boolean;
    readonly role?: string;
    readonly failProfileVersionPost?: boolean;
    readonly scopeStateToWorkspaceId?: string;
  },
) {
  const testFail = options?.testFail === true;
  const failProfileVersionPost = options?.failProfileVersionPost === true;
  const scopeWorkspaceId = options?.scopeStateToWorkspaceId ?? "ws-admin";

  function isScopedWorkspace(route: import("playwright").Route): boolean {
    const workspaceId = workspaceIdFromRoute(route);
    return workspaceId === undefined || workspaceId === scopeWorkspaceId;
  }

  await page.unroute("**/api/v1/model-provider-connections**");
  await page.unroute("**/api/v1/model-profiles**");
  await page.unroute("**/api/v1/model-resource-dependencies**");
  await page.unroute("**/api/v1/auth/workspaces**");

  const role = options?.role ?? "DEVELOPER";
  await page.route("**/api/v1/auth/workspaces**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        workspaces: mockWorkspacesForRole(role),
      }),
    });
  });

  await page.route("**/api/v1/model-resource-dependencies**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        complete: true,
        modelProfiles: [],
        modelProviderConnections: [],
      }),
    });
  });

  await page.route("**/api/v1/model-provider-connections**", async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (!isScopedWorkspace(route) && method === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ connections: [] }),
      });
      return;
    }
    if (
      method === "POST" &&
      !url.includes("/versions") &&
      !url.includes("/test")
    ) {
      state.postCounts.createConnection =
        (state.postCounts.createConnection ?? 0) + 1;
      const body = (route.request().postDataJSON() ?? {}) as {
        key: string;
        name: string;
        provider: string;
      };
      const id = `conn-${String(state.connections.length + 1)}`;
      state.connections.push({
        id,
        key: body.key,
        name: body.name,
        provider: body.provider,
      });
      state.connectionVersions[id] = [];
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id,
          workspaceId: "ws-admin",
          key: body.key,
          name: body.name,
          provider: body.provider,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
      });
      return;
    }
    if (
      method === "POST" &&
      url.includes("/versions") &&
      url.includes("/test")
    ) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          testFail
            ? {
                status: "FAILED",
                code: "MODEL_PROVIDER_UNAUTHORIZED",
                checkedAt: "2026-01-01T00:00:00.000Z",
              }
            : { status: "READY", checkedAt: "2026-01-01T00:00:00.000Z" },
        ),
      });
      return;
    }
    if (method === "POST" && url.includes("/versions")) {
      state.postCounts.appendConnectionVersion =
        (state.postCounts.appendConnectionVersion ?? 0) + 1;
      const connectionId = decodeURIComponent(
        url.split("/model-provider-connections/")[1]?.split("/")[0] ?? "",
      );
      const versionNumber =
        (state.connectionVersions[connectionId]?.length ?? 0) + 1;
      const versionId = `${connectionId}-v${String(versionNumber)}`;
      const list = state.connectionVersions[connectionId] ?? [];
      list.push({ id: versionId, version: versionNumber });
      state.connectionVersions[connectionId] = list;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: versionId,
          connectionId,
          version: versionNumber,
          provider: "OPENAI",
          credential: { configured: true },
          createdAt: "2026-01-01T00:00:00.000Z",
        }),
      });
      return;
    }
    if (method === "GET" && url.includes("/models")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          provider: "OPENAI",
          models: [{ id: "gpt-4o", displayName: "GPT-4o" }],
          truncated: false,
          catalogVerified: true,
          inferenceVerified: false,
          fetchedAt: "2026-01-01T00:00:00.000Z",
        }),
      });
      return;
    }
    if (url.includes("/versions")) {
      const connectionId = decodeURIComponent(
        url.split("/model-provider-connections/")[1]?.split("/")[0] ?? "",
      );
      const versions = (state.connectionVersions[connectionId] ?? []).map(
        (entry) => ({
          id: entry.id,
          connectionId,
          version: entry.version,
          provider: "OPENAI",
          credential: { configured: true },
          createdAt: "2026-01-01T00:00:00.000Z",
        }),
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ versions }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        connections: state.connections.map((connection) => ({
          ...connection,
          workspaceId: "ws-admin",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        })),
      }),
    });
  });

  await page.route("**/api/v1/model-profiles**", async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (!isScopedWorkspace(route) && method === "GET") {
      if (url.includes("/versions")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ versions: [] }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ modelProfiles: [] }),
      });
      return;
    }
    if (
      method === "POST" &&
      url.includes("/versions") &&
      failProfileVersionPost
    ) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "INTERNAL",
            message: "Simulated profile version failure",
          },
        }),
      });
      return;
    }
    if (method === "POST" && !url.includes("/versions")) {
      state.postCounts.createProfile =
        (state.postCounts.createProfile ?? 0) + 1;
      const body = (route.request().postDataJSON() ?? {}) as {
        key: string;
        name: string;
      };
      const id = `mp-${String(state.profiles.length + 1)}`;
      state.profiles.push({ id, key: body.key, name: body.name });
      state.profileVersions[id] = [];
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id,
          workspaceId: "ws-admin",
          key: body.key,
          name: body.name,
          createdAt: "2026-01-01T00:00:00.000Z",
        }),
      });
      return;
    }
    if (method === "POST" && url.includes("/versions")) {
      state.postCounts.appendProfileVersion =
        (state.postCounts.appendProfileVersion ?? 0) + 1;
      const profileId = decodeURIComponent(
        url.split("/model-profiles/")[1]?.split("/")[0] ?? "",
      );
      const body = (route.request().postDataJSON() ?? {}) as {
        model: string;
        provider: string;
        modelProviderConnectionVersionId?: string;
      };
      const versionNumber = (state.profileVersions[profileId]?.length ?? 0) + 1;
      const versionId = `${profileId}-v${String(versionNumber)}`;
      const list = state.profileVersions[profileId] ?? [];
      list.push({ id: versionId, version: versionNumber });
      state.profileVersions[profileId] = list;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: versionId,
          modelProfileId: profileId,
          version: versionNumber,
          provider: body.provider,
          model: body.model,
          modelProviderConnectionVersionId:
            body.modelProviderConnectionVersionId,
          createdAt: "2026-01-01T00:00:00.000Z",
        }),
      });
      return;
    }
    if (url.includes("/versions")) {
      const profileId = decodeURIComponent(
        url.split("/model-profiles/")[1]?.split("/")[0] ?? "",
      );
      const versions = (state.profileVersions[profileId] ?? []).map(
        (entry) => ({
          id: entry.id,
          modelProfileId: profileId,
          version: entry.version,
          provider: "OPENAI",
          model: "gpt-4o",
          modelProviderConnectionVersionId: Object.values(
            state.connectionVersions,
          )[0]?.[0]?.id,
          createdAt: "2026-01-01T00:00:00.000Z",
        }),
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ versions }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        modelProfiles: state.profiles.map((profile) => ({
          ...profile,
          workspaceId: "ws-admin",
          createdAt: "2026-01-01T00:00:00.000Z",
        })),
      }),
    });
  });
}

async function seedWorkspace(page: import("playwright").Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem("osva.console.selectedWorkspaceId", "ws-admin");
  });
}

describe("Models guided setup browser (UI.1B)", () => {
  let origin = "";
  let stopServer: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const server = await startConsolePreviewServer();
    origin = server.origin;
    stopServer = server.stop;
  }, 120_000);

  afterAll(async () => {
    await stopServer?.();
  });

  it("completes full setup and captures desktop evidence", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page);
      await installModelsJourneyMocks(page, state);
      await seedWorkspace(page);

      await page.setViewportSize({ width: 1440, height: 900 });
      await applyThemePreference(page, "light");
      await page.goto(`${origin}/models/connections`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("models-connections-empty").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "empty-connections-desktop-light.png"),
        fullPage: true,
      });

      await page.goto(`${origin}/models`, { waitUntil: "networkidle" });
      await page.getByTestId("models-empty-onboarding").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "empty-models-desktop-light.png"),
        fullPage: true,
      });

      await page.getByTestId("models-setup-primary-action").click();
      const dialog = page.getByTestId("model-setup-dialog");
      await dialog.waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-step-provider-light.png"),
        fullPage: false,
      });
      await dialog.locator(".models-advanced-disclosure-trigger").click();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-advanced-expanded-light.png"),
        fullPage: false,
      });
      await dialog.locator(".models-advanced-disclosure-trigger").click();

      await dialog.getByText("Advanced settings").click();
      await dialog
        .getByRole("radio", { name: "External secret reference" })
        .check();
      await dialog
        .getByRole("textbox", { name: "External secret reference" })
        .fill("OPENAI_API_KEY");
      const saveProvider = dialog.getByRole("button", {
        name: "Save & continue",
      });
      const providerVersionSave = page.waitForResponse(
        (response) =>
          response.url().includes("/model-provider-connections/") &&
          response.url().includes("/versions") &&
          response.request().method() === "POST",
      );
      await saveProvider.click();
      expect((await providerVersionSave).status()).toBe(201);
      await dialog.locator("#setup-profile-name").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-step-model-light.png"),
        fullPage: false,
      });

      await dialog.locator("#setup-profile-name").fill("Support model");
      await dialog.getByText("Advanced settings").click();
      await dialog.locator("#setup-model-id").fill("gpt-4o");
      const profileVersionSave = page.waitForResponse(
        (response) =>
          response.url().includes("/model-profiles/") &&
          response.url().includes("/versions") &&
          response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "Save & continue" }).click();
      const profileVersionResponse = await profileVersionSave;
      expect(profileVersionResponse.status()).toBe(201);
      await dialog
        .getByRole("button", { name: "Finish without testing" })
        .waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-step-test-light.png"),
        fullPage: false,
      });

      await dialog
        .getByRole("button", { name: "Finish without testing" })
        .click();
      await dialog.getByText("Your model is configured").waitFor();
      await page.screenshot({
        path: path.join(
          EVIDENCE_DIR,
          "wizard-step-complete-untested-light.png",
        ),
        fullPage: false,
      });
      await dialog.getByText("Your model is configured").waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      expect(state.postCounts.createConnection).toBe(1);
      expect(state.postCounts.appendConnectionVersion).toBe(1);
      expect(state.postCounts.createProfile).toBe(1);
      expect(state.postCounts.appendProfileVersion).toBe(1);

      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "populated-models-desktop-light.png"),
        fullPage: true,
      });

      await page.goto(`${origin}/models/connections`, {
        waitUntil: "networkidle",
      });
      await page.screenshot({
        path: path.join(
          EVIDENCE_DIR,
          "populated-connections-desktop-light.png",
        ),
        fullPage: true,
      });

      const profileId = state.profiles[0]?.id;
      const connectionId = state.connections[0]?.id;
      if (profileId !== undefined) {
        await page.goto(`${origin}/models/${profileId}`, {
          waitUntil: "networkidle",
        });
        await page.getByTestId("models-profile-detail-page").waitFor();
        await page.screenshot({
          path: path.join(
            EVIDENCE_DIR,
            "model-profile-detail-desktop-light.png",
          ),
          fullPage: true,
        });
      }
      if (connectionId !== undefined) {
        await page.goto(`${origin}/models/connections/${connectionId}`, {
          waitUntil: "networkidle",
        });
        await page.getByTestId("models-connection-detail-page").waitFor();
        await page.screenshot({
          path: path.join(EVIDENCE_DIR, "connection-detail-desktop-light.png"),
          fullPage: true,
        });
      }

      await applyThemePreference(page, "dark");
      await page.waitForTimeout(400);
      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      await page.getByTestId("model-setup-dialog").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-step-provider-dark.png"),
        fullPage: false,
      });

      expect(state.postCounts.createProfile).toBe(1);
    } finally {
      await browser.close();
    }
  }, 180_000);

  it("shows connectivity failure guidance and locks body scroll in dialog", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    state.connections.push({
      id: "conn-1",
      key: "openai",
      name: "OpenAI",
      provider: "OPENAI",
    });
    state.connectionVersions["conn-1"] = [{ id: "conn-1-v1", version: 1 }];
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page);
      await installModelsJourneyMocks(page, state, { testFail: true });
      await seedWorkspace(page);
      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      const dialog = page.getByTestId("model-setup-dialog");
      await dialog.waitFor();

      const overflowWhileOpen = await page.evaluate(
        () => document.body.style.overflow,
      );
      expect(overflowWhileOpen).toBe("hidden");

      await dialog.getByText("Use an existing connection").click();
      await dialog.locator("#setup-existing-connection").selectOption("conn-1");
      await dialog.getByText("Advanced settings").click();
      await dialog
        .locator("#setup-existing-connection-version")
        .selectOption("conn-1-v1");
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.getByLabel("Model name").fill("Fail test model");
      await dialog.getByText("Advanced settings").click();
      await dialog.locator("#setup-model-id").fill("gpt-4o");
      await dialog.getByRole("button", { name: "Save & continue" }).click();
      await dialog.getByRole("button", { name: "Test connection" }).click();
      await dialog.getByTestId("model-setup-test-guidance").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-test-failure-light.png"),
        fullPage: false,
      });
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-modal-viewport-light.png"),
        fullPage: false,
      });
      expect(state.postCounts.createConnection ?? 0).toBe(0);
    } finally {
      await browser.close();
    }
  }, 180_000);

  it("renders mobile resource cards at 320px", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    state.connections.push({
      id: "conn-1",
      key: "openai",
      name: "OpenAI",
      provider: "OPENAI",
    });
    state.connectionVersions["conn-1"] = [{ id: "conn-1-v1", version: 1 }];
    state.profiles.push({ id: "mp-1", key: "support", name: "Support model" });
    state.profileVersions["mp-1"] = [{ id: "mp-1-v1", version: 1 }];
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page);
      await installModelsJourneyMocks(page, state);
      await seedWorkspace(page);
      await page.setViewportSize({ width: 320, height: 720 });
      await page.goto(`${origin}/models`, { waitUntil: "networkidle" });
      await page.locator(".models-resource-card-list").waitFor();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "populated-models-mobile-320-light.png"),
        fullPage: true,
      });
      await page.getByTestId("models-section-nav").waitFor();
      const tabBox = await page
        .locator(".models-section-tabs-list")
        .boundingBox();
      expect(tabBox).not.toBeNull();
      if (tabBox !== null) {
        expect(tabBox.width).toBeLessThanOrEqual(320);
      }
    } finally {
      await browser.close();
    }
  }, 120_000);

  it("resumes an incomplete profile without creating another profile", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    state.connections.push({
      id: "conn-1",
      key: "openai",
      name: "OpenAI",
      provider: "OPENAI",
    });
    state.connectionVersions["conn-1"] = [{ id: "conn-1-v1", version: 1 }];
    state.profiles.push({
      id: "mp-incomplete",
      key: "support-draft",
      name: "Support draft",
    });
    state.profileVersions["mp-incomplete"] = [];
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page);
      await installModelsJourneyMocks(page, state);
      await seedWorkspace(page);

      await page.goto(`${origin}/models`, { waitUntil: "networkidle" });
      await page
        .getByRole("table")
        .getByRole("button", { name: "Complete setup", exact: true })
        .click();
      const dialog = page.getByTestId("model-setup-dialog");
      await dialog.locator("#setup-profile-name").waitFor();
      expect(await dialog.locator("#setup-profile-name").inputValue()).toBe(
        "Support draft",
      );

      await dialog.getByText("Advanced settings").click();
      await dialog.locator("#setup-model-id").fill("gpt-4o");
      await dialog.getByRole("button", { name: "Save & continue" }).click();
      await dialog
        .getByRole("button", { name: "Finish without testing" })
        .waitFor();
      expect(state.postCounts.createProfile ?? 0).toBe(0);
      expect(state.postCounts.appendProfileVersion).toBe(1);
    } finally {
      await browser.close();
    }
  }, 120_000);

  it("prevents duplicate provider saves and reopens setup via existing connection", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page);
      await installModelsJourneyMocks(page, state);
      await seedWorkspace(page);

      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      const dialog = page.getByTestId("model-setup-dialog");
      await dialog.waitFor();
      await dialog.getByText("Advanced settings").click();
      await dialog
        .getByRole("radio", { name: "External secret reference" })
        .check();
      await dialog
        .getByRole("textbox", { name: "External secret reference" })
        .fill("OPENAI_API_KEY");
      const saveButton = dialog.getByRole("button", {
        name: "Save & continue",
      });
      await saveButton.dblclick();
      await dialog.locator("#setup-profile-name").waitFor();
      expect(state.postCounts.createConnection).toBe(1);
      expect(state.postCounts.appendConnectionVersion).toBe(1);

      await dialog
        .locator(".models-setup-dialog-actions")
        .getByRole("button", { name: "Cancel" })
        .click();
      await dialog.waitFor({ state: "hidden" });

      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      await dialog.waitFor();
      await dialog.getByText("Use an existing connection").click();
      await dialog.locator("#setup-existing-connection").selectOption("conn-1");
      await dialog.getByText("Advanced settings").click();
      await dialog
        .locator("#setup-existing-connection-version")
        .selectOption("conn-1-v1");
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.locator("#setup-profile-name").waitFor();
      expect(state.postCounts.createConnection).toBe(1);
    } finally {
      await browser.close();
    }
  }, 120_000);

  it("covers permission states, workspace switches, and keyboard dismissal", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const state = createMockState();
    state.connections.push({
      id: "conn-1",
      key: "openai",
      name: "OpenAI",
      provider: "OPENAI",
    });
    state.connectionVersions["conn-1"] = [{ id: "conn-1-v1", version: 1 }];
    try {
      const page = await browser.newPage();
      await installMockConsoleApi(page, {
        workspaces: [...mockWorkspacesForRole("VIEWER")],
      });
      await installModelsJourneyMocks(page, state, { role: "VIEWER" });
      await seedWorkspace(page);
      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      const dialog = page.getByTestId("model-setup-dialog");
      await dialog.waitFor();
      await dialog
        .getByText(
          "Read-only: you can review this flow but cannot save changes.",
        )
        .waitFor();
      expect(
        await dialog
          .getByRole("button", { name: /^(Save & continue|Continue)$/ })
          .isDisabled(),
      ).toBe(true);

      await page.goto(`${origin}/models/connections/conn-1`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("models-connection-detail-page").waitFor();
      await page
        .getByText(
          "Connectivity tests require Operator, Developer, Admin, or Owner.",
        )
        .waitFor();

      await installModelsJourneyMocks(page, state, { role: "OPERATOR" });
      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      await dialog.waitFor();
      expect(
        await dialog
          .getByRole("button", { name: /^(Save & continue|Continue)$/ })
          .isDisabled(),
      ).toBe(true);

      await installModelsJourneyMocks(page, state, {
        role: "DEVELOPER",
        failProfileVersionPost: true,
      });
      await page.goto(`${origin}/models?setup=1`, { waitUntil: "networkidle" });
      await dialog.waitFor();
      await dialog.getByText("Use an existing connection").click();
      await dialog.locator("#setup-existing-connection").selectOption("conn-1");
      await dialog.getByText("Advanced settings").click();
      await dialog
        .locator("#setup-existing-connection-version")
        .selectOption("conn-1-v1");
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.locator("#setup-profile-name").fill("Failure path");
      await dialog.getByText("Advanced settings").click();
      await dialog.locator("#setup-model-id").fill("gpt-4o");
      await dialog.getByRole("button", { name: "Save & continue" }).click();
      await dialog.getByRole("alert").waitFor();
      expect(state.postCounts.createProfile ?? 0).toBe(1);
      expect(state.postCounts.appendProfileVersion ?? 0).toBe(0);

      await page.evaluate(() => {
        sessionStorage.setItem("osva.console.selectedWorkspaceId", "ws-dev");
        window.dispatchEvent(new Event("osva-workspace-selected"));
      });
      await page.waitForTimeout(500);
      await dialog.focus();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    } finally {
      await browser.close();
    }
  }, 180_000);
});
