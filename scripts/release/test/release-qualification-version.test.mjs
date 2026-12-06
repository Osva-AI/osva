import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { readRepositoryMigrationHead } from "../lib/read-migration-head.mjs";
import { readReleaseVersion } from "../read-version.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

const SCRIPT_PATH = path.join(
  REPO_ROOT,
  "scripts",
  "release",
  "release-qualification-version.mjs",
);

describe("release qualification version gate", () => {
  it("rejects stable VERSION while repository migration head is ahead of bundled metadata", () => {
    assert.ok(!readReleaseVersion().includes("-"));
    assert.notEqual(
      readRepositoryMigrationHead(),
      "0045_inference_budget_recovery",
    );

    const result = spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.match(result.stderr, /release qualification version FAIL/);
    assert.match(result.stderr, /unpublished prerelease version/);
  });
});
