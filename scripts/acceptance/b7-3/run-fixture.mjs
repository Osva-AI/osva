#!/usr/bin/env node
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  loadFixtureReadiness,
  resolveConnectorsRoot,
} from "./lib/load-fixture-readiness.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

function printHelp() {
  console.log(`Usage: pnpm acceptance:b7-3:fixture

FIXTURE_BACKED_RUNTIME_ACCEPTANCE using loopback Shopify + GA4 mocks and
in-repo stdio test fixtures. No live Shopify Admin API or Google Analytics calls.

Prerequisites:
  pnpm --filter @osva/tool-gateway build:test-stdio-fixtures
  (osva-connectors) pnpm --filter @osva-ai/connector-shopify build
  (osva-connectors) pnpm --filter @osva-ai/connector-ga4 build

Optional:
  OSVA_CONNECTORS_ROOT=<osva-connectors checkout>
`);
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  printHelp();
  process.exit(0);
}

/**
 * @param {string} message
 * @param {number} [code]
 */
function failAcceptance(message, code = 1) {
  console.error(message);
  process.exit(code);
}

const fixtureBuild = spawnSync(
  "pnpm",
  ["--filter", "@osva/tool-gateway", "build:test-stdio-fixtures"],
  { cwd: REPO_ROOT, stdio: "inherit", shell: process.platform === "win32" },
);
if (fixtureBuild.status !== 0) {
  process.exit(fixtureBuild.status ?? 1);
}

const connectorsRoot = resolveConnectorsRoot(REPO_ROOT);
if (connectorsRoot === undefined) {
  failAcceptance(
    [
      "B7.3 FIXTURE_BACKED_RUNTIME_ACCEPTANCE requires osva-connectors.",
      "Set OSVA_CONNECTORS_ROOT or place osva-connectors as a sibling of the osva repo.",
    ].join("\n"),
  );
}

if (!fs.existsSync(connectorsRoot)) {
  failAcceptance(
    `OSVA_CONNECTORS_ROOT points at a missing directory: ${connectorsRoot}`,
  );
}

for (const filter of ["@osva-ai/connector-shopify", "@osva-ai/connector-ga4"]) {
  const build = spawnSync("pnpm", ["--filter", filter, "build"], {
    cwd: connectorsRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (build.status !== 0) {
    failAcceptance(
      [
        `Required connector build failed: ${filter} in ${connectorsRoot}`,
        `Exit code: ${String(build.status ?? 1)}`,
        "Fix the osva-connectors build and rerun pnpm acceptance:b7-3:fixture",
      ].join("\n"),
      build.status ?? 1,
    );
  }
}

process.env.OSVA_CONNECTORS_ROOT = connectorsRoot;
process.env.OSVA_OSVA_REPO_ROOT = REPO_ROOT;

const readiness = await loadFixtureReadiness(REPO_ROOT);
try {
  readiness.assertB7_3FixtureAcceptanceReady({ osvaRepoRoot: REPO_ROOT });
} catch (error) {
  failAcceptance(error instanceof Error ? error.message : String(error));
}

/** @type {NodeJS.ProcessEnv} */
const fixtureEnv = {
  ...process.env,
  OSVA_CONNECTORS_ROOT: connectorsRoot,
  OSVA_OSVA_REPO_ROOT: REPO_ROOT,
};

const dockerPreflight = spawnSync(
  process.execPath,
  ["scripts/verification/docker-preflight.mjs"],
  { cwd: REPO_ROOT, stdio: "inherit", shell: false },
);
if (dockerPreflight.status !== 0) {
  process.exit(dockerPreflight.status ?? 1);
}

const result = spawnSync(
  "pnpm",
  [
    "--filter",
    "@osva/worker",
    "exec",
    "vitest",
    "run",
    "--config",
    "vitest.integration.config.ts",
    "--passWithNoTests",
    "false",
    "test/integration/b7-3-fixture-backed-runtime-acceptance.integration.test.ts",
  ],
  {
    cwd: REPO_ROOT,
    stdio: ["inherit", "pipe", "pipe"],
    shell: process.platform === "win32",
    env: fixtureEnv,
    encoding: "utf8",
  },
);

const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const passed = readiness.parseVitestPassedTestCount(output);
const expected = readiness.B7_3_FIXTURE_ACCEPTANCE_TEST_COUNT;
if (passed === undefined || passed < expected) {
  failAcceptance(
    [
      "B7.3 FIXTURE_BACKED_RUNTIME_ACCEPTANCE did not execute the required tests.",
      `Expected at least ${String(expected)} passing tests; Vitest reported: ${
        passed === undefined
          ? "unknown (could not parse output)"
          : String(passed)
      } passed.`,
      "Prerequisites may be incomplete or the suite was skipped.",
    ].join("\n"),
  );
}

process.exit(0);
