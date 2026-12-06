import { describe, expect, it } from "vitest";

import { MODEL_ERROR_CODES } from "@osva-ai/contracts";

import {
  describeModelConnectivityFailure,
  describeProviderModelDiscoveryError,
} from "../src/client/lib/model-provider-operator-errors";

describe("model provider operator errors", () => {
  it("maps discovery authentication_expired API code to update key action", () => {
    const guidance = describeProviderModelDiscoveryError({
      code: "provider_model_discovery_authentication_expired",
    });
    expect(guidance.title).toMatch(/expired/i);
    expect(guidance.actions?.some((a) => a.id === "update_api_key")).toBe(true);
  });

  it("maps connectivity model not found to change model action", () => {
    const guidance = describeModelConnectivityFailure({
      code: MODEL_ERROR_CODES.MODEL_NOT_FOUND,
    });
    expect(guidance.title).toMatch(/not found/i);
    expect(guidance.actions?.some((a) => a.id === "change_model")).toBe(true);
  });

  it("maps rate limits to retry action", () => {
    const guidance = describeModelConnectivityFailure({
      code: MODEL_ERROR_CODES.MODEL_RATE_LIMITED,
    });
    expect(guidance.actions?.some((a) => a.id === "retry")).toBe(true);
  });

  it("maps unsupported catalog discovery to manual model entry", () => {
    const guidance = describeProviderModelDiscoveryError({
      code: "provider_model_discovery_catalog_unsupported",
    });
    expect(guidance.actions?.some((a) => a.id === "change_model")).toBe(true);
    expect(
      guidance.actions?.find((a) => a.id === "change_model")?.label,
    ).toMatch(/manual/i);
  });
});
