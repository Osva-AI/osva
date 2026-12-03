import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const READINESS_RELATIVE = path.join(
  "packages",
  "tool-gateway",
  "test",
  "fixtures",
  ".build",
  "b7-3-fixture-readiness.js",
);

/**
 * @param {string} repoRoot
 */
export function fixtureReadinessModulePath(repoRoot) {
  return path.join(repoRoot, READINESS_RELATIVE);
}

/**
 * @param {string} repoRoot
 */
export async function loadFixtureReadiness(repoRoot) {
  const modulePath = fixtureReadinessModulePath(repoRoot);
  if (!fs.existsSync(modulePath)) {
    throw new Error(
      [
        "B7.3 fixture readiness module is missing.",
        `Expected: ${modulePath}`,
        "Run: pnpm --filter @osva/tool-gateway build:test-stdio-fixtures",
      ].join("\n"),
    );
  }
  return import(pathToFileURL(modulePath).href);
}

/**
 * @param {string} repoRoot
 */
export function resolveConnectorsRoot(repoRoot, env = process.env) {
  const explicit = env.OSVA_CONNECTORS_ROOT?.trim();
  if (explicit !== undefined && explicit.length > 0) {
    return path.resolve(explicit);
  }
  const sibling = path.resolve(repoRoot, "..", "osva-connectors");
  return fs.existsSync(sibling) ? sibling : undefined;
}
