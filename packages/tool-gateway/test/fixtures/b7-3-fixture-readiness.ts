import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  osvaConnectorsB7_3ConnectorDistsReady,
  resolveOsvaConnectorsCheckoutRoot,
  stdioEntryHasConnectorFixtureDependencies,
} from "./resolve-external-connector-stdio-entry.js";
import {
  missingGa4ConnectorFixtureMessage,
  resolveGa4ConnectorTestStdioEntry,
} from "./resolve-ga4-connector-test-entry.js";
import {
  missingShopifyConnectorFixtureMessage,
  resolveShopifyConnectorTestStdioEntry,
} from "./resolve-shopify-connector-test-entry.js";

/** Vitest cases in b7-3-fixture-backed-runtime-acceptance.integration.test.ts */
export const B7_3_FIXTURE_ACCEPTANCE_TEST_COUNT = 7;

const B7_3_EXPLICIT_STDIO_ENTRY_ENV_VARS = [
  "OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY",
  "OSVA_B7_3_GA4_FIXTURE_STDIO_ENTRY",
  "OSVA_SHOPIFY_CONNECTOR_TEST_STDIO_ENTRY",
  "OSVA_GA4_CONNECTOR_TEST_STDIO_ENTRY",
  "OSVA_CONNECTOR_TEST_STDIO_ENTRY",
] as const;

function resolveOsvaRepoRootFromModuleLocation(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const normalized = here.replaceAll("\\", "/");
  const depth = normalized.endsWith("/.build") ? 5 : 4;
  return path.resolve(here, ...Array.from({ length: depth }, () => ".."));
}

export function defaultOsvaRepoRoot(): string {
  const explicit = process.env.OSVA_OSVA_REPO_ROOT?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    return path.resolve(explicit);
  }
  return resolveOsvaRepoRootFromModuleLocation();
}

function validateExplicitStdioEntryEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw.length === 0) {
    return undefined;
  }
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved)) {
    return `${name} is set but the file does not exist: ${resolved}`;
  }
  if (!stdioEntryHasConnectorFixtureDependencies(resolved)) {
    return (
      `${name} points at ${resolved} but fixture dependencies could not be resolved ` +
      "(expected @osva-ai/connector-sdk under an ancestor node_modules)."
    );
  }
  return undefined;
}

export function resolveShopifyFixtureStdioEntryOrUndefined():
  string | undefined {
  const explicit = process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    const resolved = path.resolve(explicit);
    return fs.existsSync(resolved) ? resolved : undefined;
  }
  return resolveShopifyConnectorTestStdioEntry();
}

export function resolveGa4FixtureStdioEntryOrUndefined(): string | undefined {
  const explicit = process.env.OSVA_B7_3_GA4_FIXTURE_STDIO_ENTRY?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    const resolved = path.resolve(explicit);
    return fs.existsSync(resolved) ? resolved : undefined;
  }
  return resolveGa4ConnectorTestStdioEntry();
}

export function collectB7_3FixtureAcceptanceErrors(options?: {
  readonly osvaRepoRoot?: string;
}): readonly string[] {
  const osvaRepoRoot = options?.osvaRepoRoot ?? defaultOsvaRepoRoot();
  const errors: string[] = [];

  for (const name of B7_3_EXPLICIT_STDIO_ENTRY_ENV_VARS) {
    const explicitError = validateExplicitStdioEntryEnv(name);
    if (explicitError !== undefined) {
      errors.push(explicitError);
    }
  }
  if (errors.length > 0) {
    return errors;
  }

  if (resolveShopifyFixtureStdioEntryOrUndefined() === undefined) {
    errors.push(missingShopifyConnectorFixtureMessage());
  }
  if (resolveGa4FixtureStdioEntryOrUndefined() === undefined) {
    errors.push(missingGa4ConnectorFixtureMessage());
  }

  const connectorsRoot = resolveOsvaConnectorsCheckoutRoot({
    osvaRepoRoot,
  });
  if (connectorsRoot === undefined) {
    errors.push(
      [
        "osva-connectors checkout not found for B7.3 fixture acceptance.",
        "Set OSVA_CONNECTORS_ROOT to a built osva-connectors checkout, or place",
        "osva-connectors as a sibling directory of the osva repository.",
        "Then build:",
        "  pnpm --filter @osva-ai/connector-shopify build",
        "  pnpm --filter @osva-ai/connector-ga4 build",
      ].join("\n"),
    );
    return errors;
  }

  if (!osvaConnectorsB7_3ConnectorDistsReady(connectorsRoot)) {
    errors.push(
      [
        `Required connector dist artifacts are missing under ${connectorsRoot}.`,
        "Build in osva-connectors:",
        "  pnpm --filter @osva-ai/connector-shopify build",
        "  pnpm --filter @osva-ai/connector-ga4 build",
        "Expected:",
        "  packages/shopify/dist/connector.js",
        "  packages/ga4/dist/connector.js",
      ].join("\n"),
    );
  }

  return errors;
}

export function isB7_3FixtureStdioAvailable(options?: {
  readonly osvaRepoRoot?: string;
}): boolean {
  return collectB7_3FixtureAcceptanceErrors(options).length === 0;
}

export function assertB7_3FixtureAcceptanceReady(options?: {
  readonly osvaRepoRoot?: string;
}): void {
  const osvaRepoRoot = options?.osvaRepoRoot ?? defaultOsvaRepoRoot();
  process.env.OSVA_OSVA_REPO_ROOT = osvaRepoRoot;
  const errors = collectB7_3FixtureAcceptanceErrors({ osvaRepoRoot });
  if (errors.length > 0) {
    throw new Error(
      [
        "B7.3 FIXTURE_BACKED_RUNTIME_ACCEPTANCE prerequisites not satisfied:",
        "",
        ...errors,
      ].join("\n"),
    );
  }
}

export function parseVitestPassedTestCount(output: string): number | undefined {
  const match = output.match(/\bTests\s+(\d+)\s+passed\b/);
  if (match === null) {
    return undefined;
  }
  return Number.parseInt(match[1]!, 10);
}
