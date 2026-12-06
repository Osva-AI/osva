#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { compareMigrationTags } from "./lib/migration-history.mjs";
import { readRepositoryMigrationHead } from "./lib/read-migration-head.mjs";
import { readReleaseVersion } from "./read-version.mjs";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const DISTRIBUTION_PATH = path.join(
  REPO_ROOT,
  "packages",
  "cli",
  "templates",
  "compose-install",
  "distribution.json",
);

function fail(message) {
  console.error(`release qualification version FAIL: ${message}`);
  process.exit(1);
}

const platformVersion = readReleaseVersion();
const distribution = JSON.parse(fs.readFileSync(DISTRIBUTION_PATH, "utf8"));
const distributionPlatformVersion =
  typeof distribution.platformVersion === "string"
    ? distribution.platformVersion.trim()
    : "";
const distributionMigrationHead =
  typeof distribution.migrationHead === "string"
    ? distribution.migrationHead.trim()
    : "";
const repositoryMigrationHead = readRepositoryMigrationHead();

if (distributionPlatformVersion.length === 0) {
  fail("distribution.json is missing platformVersion.");
}

if (distributionMigrationHead.length === 0) {
  fail("distribution.json is missing migrationHead.");
}

if (platformVersion !== distributionPlatformVersion) {
  fail(
    `VERSION ${platformVersion} must match distribution platformVersion ${distributionPlatformVersion} during release qualification.`,
  );
}

const hasPrerelease = platformVersion.includes("-");
const migrationOrder = compareMigrationTags(
  distributionMigrationHead,
  repositoryMigrationHead,
);

if (migrationOrder === null) {
  fail(
    "Could not compare distribution and repository migration heads against locked history.",
  );
}

if (migrationOrder < 0 && !hasPrerelease) {
  fail(
    `VERSION ${platformVersion} is a published stable line while repository migration head '${repositoryMigrationHead}' is ahead of bundled migration head '${distributionMigrationHead}'. Bump to an unpublished prerelease version and refresh distribution metadata before release qualification.`,
  );
}

if (repositoryMigrationHead !== distributionMigrationHead && hasPrerelease) {
  fail(
    `Repository migration head '${repositoryMigrationHead}' still differs from distribution migration head '${distributionMigrationHead}'. Refresh distribution metadata to match the repository head before release qualification.`,
  );
}

console.log(
  `release qualification version PASS (${platformVersion}, migration head ${distributionMigrationHead})`,
);
