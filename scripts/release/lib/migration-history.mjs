import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

const MIGRATION_MANIFEST_PATH = path.join(
  REPO_ROOT,
  "packages",
  "db",
  "migration-history.manifest.json",
);

/** @returns {readonly { readonly idx: number; readonly tag: string }[]} */
export function readLockedMigrationEntries() {
  const manifest = JSON.parse(fs.readFileSync(MIGRATION_MANIFEST_PATH, "utf8"));
  const entries = manifest.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`Missing migration entries in ${MIGRATION_MANIFEST_PATH}`);
  }
  return entries.map((entry, index) => {
    if (typeof entry?.tag !== "string" || entry.tag.length === 0) {
      throw new Error(
        `Invalid migration tag at manifest index ${String(index)}`,
      );
    }
    const idx =
      typeof entry.idx === "number" && Number.isInteger(entry.idx)
        ? entry.idx
        : index;
    return { idx, tag: entry.tag };
  });
}

/** @param {string} tag */
export function migrationTagIndex(tag) {
  const entries = readLockedMigrationEntries();
  const match = entries.find((entry) => entry.tag === tag);
  if (match === undefined) {
    return null;
  }
  return match.idx;
}

/**
 * @param {string} tag
 * @returns {{ readonly ok: true } | { readonly ok: false; readonly message: string }}
 */
export function assertMigrationTagInLockedHistory(tag) {
  const trimmed = tag.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: "Migration tag must be a non-empty string." };
  }
  if (migrationTagIndex(trimmed) === null) {
    return {
      ok: false,
      message: `Migration tag '${trimmed}' is not present in locked migration history.`,
    };
  }
  return { ok: true };
}

/**
 * @param {string} leftTag
 * @param {string} rightTag
 * @returns {number | null} negative if left precedes right; null if either tag is unknown
 */
export function compareMigrationTags(leftTag, rightTag) {
  const leftIdx = migrationTagIndex(leftTag.trim());
  const rightIdx = migrationTagIndex(rightTag.trim());
  if (leftIdx === null || rightIdx === null) {
    return null;
  }
  if (leftIdx < rightIdx) {
    return -1;
  }
  if (leftIdx > rightIdx) {
    return 1;
  }
  return 0;
}

/**
 * @typedef {"development" | "release"} DistributionConsistencyMode
 */

/**
 * @param {{
 *   readonly mode: DistributionConsistencyMode;
 *   readonly distributionMigrationHead: string;
 *   readonly repositoryMigrationHead: string;
 *   readonly distributionPlatformVersion: string;
 *   readonly platformVersion: string;
 * }} input
 * @returns {string[]}
 */
export function migrationHeadConsistencyFailures(input) {
  const failures = [];
  const distributionHead = input.distributionMigrationHead.trim();
  const repositoryHead = input.repositoryMigrationHead.trim();

  if (distributionHead.length === 0) {
    failures.push(
      "distribution.json must declare migrationHead for the shipped platform release.",
    );
    return failures;
  }

  const publishedInHistory =
    assertMigrationTagInLockedHistory(distributionHead);
  if (!publishedInHistory.ok) {
    failures.push(publishedInHistory.message);
    return failures;
  }

  const repositoryInHistory = assertMigrationTagInLockedHistory(repositoryHead);
  if (!repositoryInHistory.ok) {
    failures.push(repositoryInHistory.message);
    return failures;
  }

  const order = compareMigrationTags(distributionHead, repositoryHead);
  if (order === null) {
    failures.push(
      "Could not order distribution and repository migration heads against locked history.",
    );
    return failures;
  }

  if (order > 0) {
    failures.push(
      `distribution.json migrationHead '${distributionHead}' is ahead of repository migration head '${repositoryHead}'.`,
    );
    return failures;
  }

  if (input.mode === "release" && repositoryHead !== distributionHead) {
    failures.push(
      `Repository migration head is '${repositoryHead}' but distribution.json migrationHead is '${distributionHead}'. Bump VERSION, refresh distribution metadata, and align migration head before release qualification.`,
    );
  }

  return failures;
}
