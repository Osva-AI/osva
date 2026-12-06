import { describe, expect, it } from "vitest";

import {
  buildProfileSetupResumeState,
  buildSetupResumeState,
  dedupeResourceKey,
  deriveModelsWorkspacePrimaryAction,
  describeModelConfigurationStatus,
  describeProfileListActionLabel,
  resolveProfileConfigurationStatus,
  slugModelResourceKeyFromName,
} from "../src/client/lib/model-guided-setup";

describe("model-guided-setup", () => {
  it("slugifies resource keys from names", () => {
    expect(slugModelResourceKeyFromName("Customer Support Model")).toBe(
      "customer-support-model",
    );
  });

  it("dedupes taken keys", () => {
    const taken = new Set(["openai"]);
    expect(dedupeResourceKey("openai", taken)).toBe("openai-2");
  });

  it("derives empty workspace setup action", () => {
    expect(
      deriveModelsWorkspacePrimaryAction({
        connections: [],
        connectionVersionsById: new Map(),
        profiles: [],
        profileVersions: [],
      }).kind,
    ).toBe("setup_model");
  });

  it("builds resume state for incomplete workspace resources", () => {
    expect(
      buildSetupResumeState({
        kind: "complete_profile",
        label: "Complete model setup",
        profileId: "mp-2",
      }),
    ).toEqual({ profileId: "mp-2", initialStep: "model" });
    expect(buildProfileSetupResumeState("mp-2", "incomplete").profileId).toBe(
      "mp-2",
    );
  });

  it("labels configured versus incomplete status for display", () => {
    expect(describeModelConfigurationStatus("configured")).toBe("Configured");
    expect(describeModelConfigurationStatus("incomplete")).toBe(
      "Setup incomplete",
    );
  });

  it("detects profiles missing connection bindings", () => {
    const status = resolveProfileConfigurationStatus([
      {
        id: "v-1",
        modelProfileId: "p-1",
        version: 1,
        provider: "OPENAI",
        model: "gpt-4o",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(status).toBe("connection_required");
    expect(describeProfileListActionLabel(status)).toBe("Complete setup");
    expect(describeProfileListActionLabel("configured")).toBe("Manage");
  });
});
