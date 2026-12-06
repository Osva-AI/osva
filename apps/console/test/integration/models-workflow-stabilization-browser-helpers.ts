import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright";

import { HUMAN_PASSWORD, OPERATOR_EMAIL } from "./m12-3-harness.js";
import { waitForOverview } from "./m18-1a-browser-helpers.js";

export const STABILIZATION_EVIDENCE_DIR = path.join(
  process.cwd(),
  "artifacts",
  "models-workflow-stabilization",
);

export async function launchStabilizationChromium(): Promise<
  typeof import("playwright").chromium
> {
  try {
    const { chromium } = await import("playwright");
    return chromium;
  } catch {
    throw new Error(
      "playwright is required for models workflow browser acceptance",
    );
  }
}

export async function captureStabilizationEvidence(
  page: Page,
  fileName: string,
): Promise<void> {
  mkdirSync(STABILIZATION_EVIDENCE_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(STABILIZATION_EVIDENCE_DIR, fileName),
    fullPage: true,
  });
}

export async function loginStabilizationOperator(
  page: Page,
  consoleOrigin: string,
): Promise<void> {
  await page.goto(`${consoleOrigin}/login`);
  await page.fill('input[type="email"]', OPERATOR_EMAIL);
  await page.fill('input[type="password"]', HUMAN_PASSWORD);
  const workspaceButton = page
    .locator(".workspace-select-list button")
    .filter({ hasText: "ws-m12-3-a" });
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/auth/login") &&
        response.status() === 200,
    ),
    page.click('button[type="submit"]'),
  ]);
  await Promise.race([
    page.waitForURL(/\/overview/, { timeout: 90_000 }),
    workspaceButton.waitFor({ state: "visible", timeout: 90_000 }),
  ]);
  if (page.url().includes("/select-workspace")) {
    await workspaceButton.click();
    await waitForOverview(page);
    return;
  }
  if (page.url().includes("/overview")) {
    await waitForOverview(page);
    return;
  }
  await page.goto(`${consoleOrigin}/select-workspace`);
  await workspaceButton.waitFor({ state: "visible", timeout: 90_000 });
  await workspaceButton.click();
  await waitForOverview(page);
}

export async function openRowMoreMenu(
  page: Page,
  rowIndex: number,
): Promise<void> {
  const buttons = page.getByRole("button", { name: "More actions" });
  await buttons.nth(rowIndex).waitFor({ state: "visible", timeout: 30_000 });
  await buttons.nth(rowIndex).click();
  await page.getByRole("menu").waitFor({ state: "visible", timeout: 10_000 });
}

export async function closeRowMenuWithEscape(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden", timeout: 10_000 });
}
