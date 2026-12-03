import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  fixtureReadinessModulePath,
  loadFixtureReadiness,
} from "../lib/load-fixture-readiness.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

const RUN_FIXTURE = path.join(
  REPO_ROOT,
  "scripts",
  "acceptance",
  "b7-3",
  "run-fixture.mjs",
);

function ensureFixtureReadinessBuilt() {
  const readinessPath = fixtureReadinessModulePath(REPO_ROOT);
  if (fs.existsSync(readinessPath)) {
    return;
  }
  const build = spawnSync(
    "pnpm",
    ["--filter", "@osva/tool-gateway", "build:test-stdio-fixtures"],
    { cwd: REPO_ROOT, stdio: "inherit", shell: process.platform === "win32" },
  );
  assert.equal(build.status, 0);
}

test("run-fixture exits non-zero when OSVA_CONNECTORS_ROOT points at a missing directory", () => {
  const build = spawnSync(
    "pnpm",
    ["--filter", "@osva/tool-gateway", "build:test-stdio-fixtures"],
    { cwd: REPO_ROOT, stdio: "pipe", shell: process.platform === "win32" },
  );
  assert.equal(build.status, 0);

  const missingRoot = path.join(os.tmpdir(), `osva-missing-conn-${Date.now()}`);
  const run = spawnSync(process.execPath, [RUN_FIXTURE], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      OSVA_CONNECTORS_ROOT: missingRoot,
    },
    encoding: "utf8",
  });
  assert.notEqual(run.status, 0);
  const combined = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  assert.match(combined, /missing directory/i);
});

test("assertB7_3FixtureAcceptanceReady rejects a missing explicit stdio override", async () => {
  ensureFixtureReadinessBuilt();
  const readiness = await loadFixtureReadiness(REPO_ROOT);
  const missingEntry = path.join(
    os.tmpdir(),
    `osva-b7-3-missing-stdio-${Date.now()}.js`,
  );
  const previous = process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY;
  process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY = missingEntry;
  try {
    assert.throws(
      () =>
        readiness.assertB7_3FixtureAcceptanceReady({
          osvaRepoRoot: REPO_ROOT,
        }),
      (error) =>
        error instanceof Error &&
        error.message.includes("OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY"),
    );
  } finally {
    if (previous === undefined) {
      delete process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY;
    } else {
      process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY = previous;
    }
  }
});
