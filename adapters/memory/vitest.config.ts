import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // architecture.test.ts scans all domain/contracts sources; under turbo
    // parallel load that scan can exceed Vitest's 5s default (see failure log).
    testTimeout: 15_000,
  },
});
