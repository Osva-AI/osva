import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  B7_3_FIXTURE_ACCEPTANCE_TEST_COUNT,
  collectB7_3FixtureAcceptanceErrors,
  parseVitestPassedTestCount,
} from "./b7-3-fixture-readiness.js";

const ENV_KEYS = [
  "OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY",
  "OSVA_B7_3_GA4_FIXTURE_STDIO_ENTRY",
  "OSVA_CONNECTORS_ROOT",
] as const;

function saveEnv(): Record<string, string | undefined> {
  const saved: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe("b7-3-fixture-readiness", () => {
  let savedEnv: Record<string, string | undefined>;

  afterEach(() => {
    restoreEnv(savedEnv);
  });

  it("reports a missing explicit Shopify stdio override", () => {
    savedEnv = saveEnv();
    process.env.OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY = path.join(
      os.tmpdir(),
      `osva-missing-shopify-${Date.now()}.js`,
    );
    const errors = collectB7_3FixtureAcceptanceErrors();
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain("OSVA_B7_3_SHOPIFY_FIXTURE_STDIO_ENTRY");
  });

  it("reports missing connector dist under a connectors root", () => {
    savedEnv = saveEnv();
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "osva-b7-3-dist-"));
    const osvaRoot = path.join(sandbox, "osva");
    const connectors = path.join(sandbox, "osva-connectors");
    fs.mkdirSync(osvaRoot);
    fs.mkdirSync(connectors);
    process.env.OSVA_CONNECTORS_ROOT = connectors;
    const errors = collectB7_3FixtureAcceptanceErrors({
      osvaRepoRoot: osvaRoot,
    });
    expect(errors.some((line) => line.includes("connector dist"))).toBe(true);
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it("parses Vitest passed test counts", () => {
    expect(parseVitestPassedTestCount(" Tests  7 passed (7)")).toBe(
      B7_3_FIXTURE_ACCEPTANCE_TEST_COUNT,
    );
    expect(parseVitestPassedTestCount("no summary")).toBeUndefined();
  });
});
