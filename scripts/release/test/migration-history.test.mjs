import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertMigrationTagInLockedHistory,
  compareMigrationTags,
  migrationHeadConsistencyFailures,
} from "../lib/migration-history.mjs";
import { readRepositoryMigrationHead } from "../lib/read-migration-head.mjs";

const PUBLISHED_HEAD = "0045_inference_budget_recovery";
const REPOSITORY_HEAD = readRepositoryMigrationHead();

describe("locked migration history validation", () => {
  it("treats published v1.2.0 migration head as valid history", () => {
    const result = assertMigrationTagInLockedHistory(PUBLISHED_HEAD);
    assert.equal(result.ok, true);
  });

  it("rejects unknown migration heads in both development and release modes", () => {
    const unknown = "9999_missing_migration";
    for (const mode of ["development", "release"]) {
      const failures = migrationHeadConsistencyFailures({
        mode,
        distributionMigrationHead: unknown,
        repositoryMigrationHead: REPOSITORY_HEAD,
        distributionPlatformVersion: "1.2.0",
        platformVersion: "1.2.0",
      });
      assert.ok(
        failures.some((message) =>
          message.includes("locked migration history"),
        ),
        mode,
      );
    }
  });

  it("allows repository head 0049 with published distribution head 0045 in development mode", () => {
    assert.notEqual(REPOSITORY_HEAD, PUBLISHED_HEAD);
    const failures = migrationHeadConsistencyFailures({
      mode: "development",
      distributionMigrationHead: PUBLISHED_HEAD,
      repositoryMigrationHead: REPOSITORY_HEAD,
      distributionPlatformVersion: "1.2.0",
      platformVersion: "1.2.0",
    });
    assert.deepEqual(failures, []);
  });

  it("fails strict release qualification when heads diverge", () => {
    const failures = migrationHeadConsistencyFailures({
      mode: "release",
      distributionMigrationHead: PUBLISHED_HEAD,
      repositoryMigrationHead: REPOSITORY_HEAD,
      distributionPlatformVersion: "1.2.0",
      platformVersion: "1.2.0",
    });
    assert.ok(
      failures.some((message) => message.includes("release qualification")),
    );
  });

  it("rejects distribution migration heads ahead of the repository head", () => {
    const order = compareMigrationTags(REPOSITORY_HEAD, PUBLISHED_HEAD);
    assert.ok(
      order > 0,
      "repository head must be after published head on this branch",
    );

    const failures = migrationHeadConsistencyFailures({
      mode: "development",
      distributionMigrationHead: REPOSITORY_HEAD,
      repositoryMigrationHead: PUBLISHED_HEAD,
      distributionPlatformVersion: "1.2.0",
      platformVersion: "1.2.0",
    });
    assert.ok(
      failures.some((message) =>
        message.includes("ahead of repository migration head"),
      ),
    );
  });
});
