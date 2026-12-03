import { afterAll, beforeAll, describe, it } from "vitest";

import { startConsolePreviewServer } from "./m18-1a-browser-helpers.js";
import {
  assertAuthContrast,
  assertAuthPanelContrast,
  captureAuthEvidence,
  installAuthenticatedMembershipsErrorApi,
  installAuthenticatedNoWorkspaceApi,
  installUnauthenticatedAuthApi,
  openAuthRoute,
} from "./ux-v2-auth-browser-helpers.js";

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "laptop-1280", width: 1280, height: 800 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-320", width: 320, height: 568 },
] as const;

const ROUTES = [
  { path: "/login", heading: "Welcome back" },
  { path: "/setup", heading: "Activate your account" },
  { path: "/recovery", heading: "Reset your password" },
] as const;

describe("UX V2 authentication browser evidence", () => {
  let origin = "";
  let stopServer: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    const server = await startConsolePreviewServer();
    origin = server.origin;
    stopServer = server.stop;
  }, 120_000);

  afterAll(async () => {
    await stopServer?.();
  });

  for (const theme of ["light", "dark"] as const) {
    for (const viewport of VIEWPORTS) {
      for (const route of ROUTES) {
        it(`captures ${route.path} at ${viewport.name} (${theme})`, async () => {
          const { chromium } = await import("playwright");
          const browser = await chromium.launch({ headless: true });
          const context = await browser.newContext();
          const page = await context.newPage();
          try {
            await installUnauthenticatedAuthApi(page);
            await page.setViewportSize({
              width: viewport.width,
              height: viewport.height,
            });
            await openAuthRoute(page, origin, route.path, theme);
            await captureAuthEvidence(
              page,
              `${viewport.name}-${route.path.slice(1)}-${theme}.png`,
              {
                expectedViewportWidth: viewport.width,
                assertState: async () => {
                  await page
                    .getByRole("heading", { name: route.heading, level: 1 })
                    .waitFor();
                  await page
                    .locator(".auth-form-submit, .auth-form")
                    .first()
                    .waitFor();
                  const primary = page
                    .locator(".auth-form .button.primary")
                    .first();
                  await primary.waitFor();
                  await assertAuthContrast(page, theme);
                },
              },
            );
          } finally {
            await page.close();
            await browser.close();
          }
        });
      }
    }
  }

  for (const theme of ["light", "dark"] as const) {
    it(`captures no-workspace access (${theme}) with contrast`, async () => {
      const { chromium } = await import("playwright");
      const browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      try {
        await installAuthenticatedNoWorkspaceApi(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await openAuthRoute(page, origin, "/overview", theme);
        await captureAuthEvidence(
          page,
          `desktop-1440-no-workspace-${theme}.png`,
          {
            expectedViewportWidth: 1440,
            assertState: async () => {
              await page
                .getByRole("heading", { name: "No workspace access" })
                .waitFor();
              await page.getByRole("button", { name: "Sign out" }).waitFor();
              await assertAuthPanelContrast(page, theme);
            },
          },
        );
      } finally {
        await page.close();
        await browser.close();
      }
    });
  }

  for (const theme of ["light", "dark"] as const) {
    it(`captures membership load error (${theme}) with contrast`, async () => {
      const { chromium } = await import("playwright");
      const browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      try {
        await installAuthenticatedMembershipsErrorApi(page);
        await page.setViewportSize({ width: 1440, height: 900 });
        await openAuthRoute(page, origin, "/select-workspace", theme);
        await captureAuthEvidence(
          page,
          `desktop-1440-memberships-error-${theme}.png`,
          {
            expectedViewportWidth: 1440,
            assertState: async () => {
              await page
                .getByRole("heading", { name: "Could not load workspaces" })
                .waitFor();
              await page.getByRole("button", { name: "Retry" }).waitFor();
              await assertAuthPanelContrast(page, theme);
            },
          },
        );
      } finally {
        await page.close();
        await browser.close();
      }
    });
  }

  it("captures setup success state with primary contrast (light)", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    try {
      await installUnauthenticatedAuthApi(page);
      await page.route("**/api/v1/auth/setup/complete", async (route) => {
        await route.fulfill({ status: 204 });
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      await openAuthRoute(page, origin, "/setup", "light");
      await page.getByLabel(/^Setup token/).fill("synthetic-setup-token");
      await page.getByLabel(/^New password/).fill("synthetic-password-ok-12");
      await page
        .getByLabel(/^Confirm new password/)
        .fill("synthetic-password-ok-12");
      await page.getByRole("button", { name: "Activate account" }).click();
      await captureAuthEvidence(page, "desktop-1440-setup-success-light.png", {
        expectedViewportWidth: 1440,
        assertState: async () => {
          await page
            .getByRole("heading", { name: "Account activated" })
            .waitFor();
          await assertAuthPanelContrast(page, "light");
        },
      });
    } finally {
      await page.close();
      await browser.close();
    }
  });

  it("captures workspace selection and no-workspace states", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      const { installMockConsoleApi } =
        await import("./m18-1a-browser-helpers.js");
      await installMockConsoleApi(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(() => {
        localStorage.setItem("osva.console.themePreference", "dark");
        document.documentElement.dataset.theme = "dark";
      });
      await page.goto(`${origin}/select-workspace`, {
        waitUntil: "networkidle",
      });
      await captureAuthEvidence(
        page,
        "desktop-1440-select-workspace-dark.png",
        {
          expectedViewportWidth: 1440,
          assertState: async () => {
            await page
              .getByRole("heading", { name: "Select a workspace" })
              .waitFor();
            await page
              .locator(".workspace-select-list button")
              .first()
              .waitFor();
          },
        },
      );

      await installAuthenticatedNoWorkspaceApi(page);
      await page.goto(`${origin}/overview`, { waitUntil: "networkidle" });
      await captureAuthEvidence(page, "desktop-1440-no-workspace-dark.png", {
        expectedViewportWidth: 1440,
        assertState: async () => {
          await page
            .getByRole("heading", { name: "No workspace access" })
            .waitFor();
          await assertAuthPanelContrast(page, "dark");
        },
      });
    } finally {
      await page.close();
      await browser.close();
    }
  });

  it("captures login error state on mobile", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    try {
      await installUnauthenticatedAuthApi(page);
      await page.route("**/api/v1/auth/login", async (route) => {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ message: "Unauthorized" }),
        });
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await openAuthRoute(page, origin, "/login", "light");
      await page.getByLabel(/^Email/).fill("operator@example.test");
      await page.getByLabel(/^Password/).fill("synthetic-password");
      await page.getByRole("button", { name: "Sign in" }).click();
      await captureAuthEvidence(page, "mobile-390-login-error-light.png", {
        expectedViewportWidth: 390,
        assertState: async () => {
          await page.getByText("Email or password is incorrect.").waitFor();
        },
      });
    } finally {
      await page.close();
      await browser.close();
    }
  });
});
