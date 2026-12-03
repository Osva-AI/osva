import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Page } from "playwright";

const consoleRoot = path.resolve(process.cwd());

export const UX_V2_AUTH_EVIDENCE_DIR = path.join(
  consoleRoot,
  "artifacts",
  "ux-v2-auth-browser",
);

function parseRgb(value: string): [number, number, number] | undefined {
  const match =
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value) ??
    /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)/.exec(value);
  if (match === null) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function contrastRatio(foreground: string, background: string): number {
  const fg = parseRgb(foreground);
  const bg = parseRgb(background);
  if (fg === undefined || bg === undefined) {
    return 0;
  }
  const l1 =
    0.2126 * relativeLuminance(fg[0]) +
    0.7152 * relativeLuminance(fg[1]) +
    0.0722 * relativeLuminance(fg[2]);
  const l2 =
    0.2126 * relativeLuminance(bg[0]) +
    0.7152 * relativeLuminance(bg[1]) +
    0.0722 * relativeLuminance(bg[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureAuthEvidenceDir(): void {
  mkdirSync(UX_V2_AUTH_EVIDENCE_DIR, { recursive: true });
}

export async function captureAuthEvidence(
  page: Page,
  fileName: string,
  options: {
    readonly expectedViewportWidth: number;
    readonly assertState?: () => Promise<void>;
  },
): Promise<string> {
  ensureAuthEvidenceDir();
  const viewport = page.viewportSize();
  if (viewport?.width !== options.expectedViewportWidth) {
    throw new Error(
      `Expected viewport width ${String(options.expectedViewportWidth)}, got ${String(viewport?.width)}`,
    );
  }
  await options.assertState?.();
  const filePath = path.join(UX_V2_AUTH_EVIDENCE_DIR, fileName);
  await page.screenshot({ path: filePath, fullPage: true });
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth + 1;
  });
  if (overflow) {
    throw new Error(`Horizontal overflow detected for ${fileName}`);
  }
  return filePath;
}

export interface AuthContrastMeasurements {
  readonly theme: "light" | "dark";
  readonly buttonText: string;
  readonly buttonBg: string;
  readonly buttonContrast: number;
  readonly headingText?: string;
  readonly headingBg?: string;
  readonly headingContrast?: number;
}

function contrastFailure(
  theme: "light" | "dark",
  label: string,
  foreground: string,
  background: string,
  measured: number,
  minimum: number,
): Error {
  return new Error(
    `${theme}: ${label} contrast ${measured.toFixed(2)}:1 below ${String(minimum)}:1 (${foreground} on ${background})`,
  );
}

export function assertMinimumContrast(
  theme: "light" | "dark",
  label: string,
  foreground: string,
  background: string,
  minimum: number,
): number {
  const measured = contrastRatio(foreground, background);
  if (measured < minimum) {
    throw contrastFailure(
      theme,
      label,
      foreground,
      background,
      measured,
      minimum,
    );
  }
  return measured;
}

export async function measureAuthPrimaryButton(
  page: Page,
  theme: "light" | "dark",
): Promise<AuthContrastMeasurements> {
  const samples = await page.evaluate(() => {
    const primary = document.querySelector(
      ".auth-shell .button.primary",
    ) as HTMLElement | null;
    const heading =
      (document.querySelector(".auth-form-header h1") as HTMLElement | null) ??
      (document.querySelector(".auth-success-state h2") as HTMLElement | null);
    if (primary === null || heading === null) {
      return undefined;
    }
    const primaryStyle = getComputedStyle(primary);
    const headingStyle = getComputedStyle(heading);
    const canvasBg = getComputedStyle(document.body).backgroundColor;
    return {
      buttonText: primaryStyle.color,
      buttonBg: primaryStyle.backgroundColor,
      headingText: headingStyle.color,
      headingBg: canvasBg,
    };
  });
  if (samples === undefined) {
    throw new Error("Could not sample auth primary button contrast.");
  }
  const buttonContrast = assertMinimumContrast(
    theme,
    "primary button",
    samples.buttonText,
    samples.buttonBg,
    4.5,
  );
  const headingContrast = assertMinimumContrast(
    theme,
    "heading",
    samples.headingText,
    samples.headingBg,
    4.5,
  );
  return {
    theme,
    buttonText: samples.buttonText,
    buttonBg: samples.buttonBg,
    buttonContrast,
    headingText: samples.headingText,
    headingBg: samples.headingBg,
    headingContrast,
  };
}

/** Full auth form route: inputs, heading, and primary button. */
export async function assertAuthContrast(
  page: Page,
  theme: "light" | "dark",
): Promise<AuthContrastMeasurements> {
  const samples = await page.evaluate(() => {
    const input = document.querySelector(
      ".auth-form .ui-control",
    ) as HTMLElement | null;
    const primary = document.querySelector(
      ".auth-shell .button.primary",
    ) as HTMLElement | null;
    const heading = document.querySelector(
      ".auth-form-header h1",
    ) as HTMLElement | null;
    const panel = document.querySelector(
      ".auth-form-panel",
    ) as HTMLElement | null;
    if (input === null || primary === null || heading === null) {
      return undefined;
    }
    const inputStyle = getComputedStyle(input);
    const primaryStyle = getComputedStyle(primary);
    const headingStyle = getComputedStyle(heading);
    const canvasBg = getComputedStyle(document.body).backgroundColor;
    const panelBg = getComputedStyle(panel ?? document.body).backgroundColor;
    return {
      inputText: inputStyle.color,
      inputBg: inputStyle.backgroundColor,
      inputBorder: inputStyle.borderColor,
      inputBorderWidth: inputStyle.borderWidth,
      buttonText: primaryStyle.color,
      buttonBg: primaryStyle.backgroundColor,
      headingText: headingStyle.color,
      headingBg: canvasBg,
      panelBg,
    };
  });
  if (samples === undefined) {
    throw new Error("Could not sample auth contrast colors.");
  }
  const adjacentBg =
    samples.panelBg === "rgba(0, 0, 0, 0)" || samples.panelBg === "transparent"
      ? samples.headingBg
      : samples.panelBg;
  if (samples.inputBorderWidth === "0px") {
    throw new Error(`${theme}: input border is not visible.`);
  }
  assertMinimumContrast(
    theme,
    "input border",
    samples.inputBorder,
    adjacentBg,
    3,
  );
  assertMinimumContrast(
    theme,
    "input text",
    samples.inputText,
    samples.inputBg,
    4.5,
  );
  assertMinimumContrast(
    theme,
    "heading",
    samples.headingText,
    samples.headingBg,
    4.5,
  );
  const buttonContrast = assertMinimumContrast(
    theme,
    "primary button",
    samples.buttonText,
    samples.buttonBg,
    4.5,
  );
  const headingContrast = contrastRatio(samples.headingText, samples.headingBg);
  return {
    theme,
    buttonText: samples.buttonText,
    buttonBg: samples.buttonBg,
    buttonContrast,
    headingText: samples.headingText,
    headingBg: samples.headingBg,
    headingContrast,
  };
}

/** Auth panels without a form (no-workspace, membership error, success). */
export async function assertAuthPanelContrast(
  page: Page,
  theme: "light" | "dark",
): Promise<AuthContrastMeasurements> {
  return measureAuthPrimaryButton(page, theme);
}

export async function installUnauthenticatedAuthApi(page: Page): Promise<void> {
  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ message: "Unauthorized" }),
    });
  });
}

export async function installAuthenticatedNoWorkspaceApi(
  page: Page,
): Promise<void> {
  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: "user-browser-0",
        sessionId: "session-browser-0",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    });
  });
  await page.route("**/api/v1/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: "user-browser-0",
        email: "operator@example.test",
        displayName: "Operator",
        status: "ACTIVE",
      }),
    });
  });
  await page.route("**/api/v1/auth/workspaces", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ workspaces: [] }),
    });
  });
}

export async function installAuthenticatedMembershipsErrorApi(
  page: Page,
): Promise<void> {
  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: "user-browser-0",
        sessionId: "session-browser-0",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    });
  });
  await page.route("**/api/v1/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: "user-browser-0",
        email: "operator@example.test",
        displayName: "Operator",
        status: "ACTIVE",
      }),
    });
  });
  await page.route("**/api/v1/auth/workspaces", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ message: "Unavailable" }),
    });
  });
}

export async function openAuthRoute(
  page: Page,
  origin: string,
  routePath: string,
  theme: "light" | "dark",
): Promise<void> {
  await page.addInitScript((preference) => {
    localStorage.setItem("osva.console.themePreference", preference);
    document.documentElement.dataset.theme = preference;
    document.documentElement.style.colorScheme = preference;
  }, theme);
  await page.goto(`${origin}${routePath}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".auth-shell");
}
