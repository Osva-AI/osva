#!/usr/bin/env node
import { checkComposeDistributionConsistency } from "./lib/compose-distribution-consistency.mjs";

function parseMode(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mode") {
      const value = argv[index + 1];
      if (value !== "development" && value !== "release") {
        throw new Error(
          `Invalid --mode ${String(value)} (expected development or release)`,
        );
      }
      return value;
    }
    if (arg === "--development") {
      return "development";
    }
    if (arg === "--release") {
      return "release";
    }
    if (arg === "--help" || arg === "-h") {
      console.log(`Usage: node scripts/release/compose-distribution-consistency.mjs [--mode development|release]

Default mode: release (strict migration-head equality).
Development mode allows repository migration head to advance beyond bundled distribution metadata.`);
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return "release";
}

const mode = parseMode(process.argv.slice(2));
const result = checkComposeDistributionConsistency({ mode });

if (result.ok) {
  const label =
    mode === "development"
      ? "compose distribution consistency PASS (development)"
      : "compose distribution consistency PASS (release qualification)";
  console.log(
    `${label} (platform ${result.details.platformVersion}, bundled migration head ${result.details.distributionMigrationHead}, repository migration head ${result.details.repositoryMigrationHead})`,
  );
  process.exit(0);
}

const failLabel =
  mode === "development"
    ? "compose distribution consistency FAIL (development):"
    : "compose distribution consistency FAIL (release qualification):";
console.error(failLabel);
for (const failure of result.failures) {
  console.error(`  - ${failure}`);
}
process.exit(1);
