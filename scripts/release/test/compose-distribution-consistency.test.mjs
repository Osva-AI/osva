import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { checkComposeDistributionConsistency } from "../lib/compose-distribution-consistency.mjs";
import { readReleaseVersion } from "../read-version.mjs";
import { readRepositoryMigrationHead } from "../lib/read-migration-head.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

const SCRIPT_PATH = path.join(
  REPO_ROOT,
  "scripts",
  "release",
  "compose-distribution-consistency.mjs",
);

describe("compose distribution consistency", () => {
  it("aligns distribution manifest image tag with platform VERSION", () => {
    for (const mode of ["development", "release"]) {
      const result = checkComposeDistributionConsistency({ mode });
      const platformVersion = readReleaseVersion();
      assert.equal(
        result.details.distributionPlatformVersion,
        platformVersion,
        `platformVersion mismatch in distribution.json (${mode})`,
      );

      const tag = result.details.distributionImageRef.split(":").at(-1);
      assert.equal(tag, platformVersion, mode);
    }
  });

  it("lists repository and distribution migration heads in details", () => {
    const result = checkComposeDistributionConsistency({ mode: "development" });
    assert.equal(
      result.details.repositoryMigrationHead,
      readRepositoryMigrationHead(),
    );
    assert.ok(
      result.details.distributionMigrationHead.length > 0,
      "distribution.json must declare migrationHead",
    );
  });

  it("passes development validation when repository head advances beyond bundled distribution head", () => {
    const development = checkComposeDistributionConsistency({
      mode: "development",
    });
    assert.equal(development.ok, true, development.failures.join("; "));
  });

  it("fails release qualification when repository and bundled migration heads diverge", () => {
    const release = checkComposeDistributionConsistency({ mode: "release" });
    assert.equal(release.ok, false);
    assert.ok(
      release.failures.some((message) =>
        message.includes("release qualification"),
      ),
    );
  });

  it("still fails development validation for non-migration distribution mismatches", () => {
    const result = checkComposeDistributionConsistency({ mode: "development" });
    const failuresWithoutMigration = result.failures.filter(
      (message) => !message.includes("migration head"),
    );
    assert.equal(
      failuresWithoutMigration.length,
      0,
      result.failures.join("; "),
    );
  });

  it("runs CLI modes with distinct pass labels", () => {
    const developmentScript = spawnSync(
      process.execPath,
      [SCRIPT_PATH, "--mode", "development"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.equal(
      developmentScript.status,
      0,
      developmentScript.stderr || developmentScript.stdout,
    );
    assert.match(
      developmentScript.stdout,
      /compose distribution consistency PASS \(development\)/,
    );

    const releaseScript = spawnSync(
      process.execPath,
      [SCRIPT_PATH, "--release"],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
      },
    );
    assert.equal(
      releaseScript.status,
      1,
      "release qualification must fail on this branch",
    );
    assert.match(
      releaseScript.stderr,
      /compose distribution consistency FAIL \(release qualification\)/,
    );
  });
});
