import { MODEL_ERROR_CODES } from "@osva-ai/contracts";
import {
  ModelGatewayError,
  type ModelProviderAdapter,
} from "@osva/model-gateway";
import { describe, expect, it } from "vitest";

import {
  MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS,
  MODEL_PROVIDER_CONNECTIVITY_PROBE_RETRY_MAX_OUTPUT_TOKENS,
  MODEL_PROVIDER_CONNECTIVITY_PROBE_USER_MESSAGE,
  runModelProviderConnectivityProbe,
} from "../src/model-provider-connectivity-probe.js";

describe("runModelProviderConnectivityProbe", () => {
  it("retries once with 4096 tokens only after confirmed output-token exhaustion", async () => {
    const budgets: number[] = [];
    const adapter = createBudgetTrackingAdapter(budgets, (budget) => {
      if (budget === MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS) {
        throw new ModelGatewayError(
          MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
          "The model provider exhausted the output token budget before returning text.",
          { provider: "anthropic", retryable: false },
        );
      }
      return { text: "ok", finishReason: "stop" as const };
    });

    const result = await runModelProviderConnectivityProbe({
      adapter,
      provider: "ANTHROPIC",
      model: "claude-sonnet-5-5",
      signal: AbortSignal.timeout(5_000),
    });

    expect(result.ok).toBe(true);
    expect(budgets).toEqual([
      MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS,
      MODEL_PROVIDER_CONNECTIVITY_PROBE_RETRY_MAX_OUTPUT_TOKENS,
    ]);
  });

  it("does not retry authentication failures", async () => {
    let attempts = 0;
    const adapter: ModelProviderAdapter = {
      generateText: async () => {
        attempts += 1;
        throw new ModelGatewayError(
          MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
          "invalid key",
          { provider: "anthropic", retryable: false },
        );
      },
    };

    const result = await runModelProviderConnectivityProbe({
      adapter,
      provider: "ANTHROPIC",
      model: "claude-sonnet-5-5",
      signal: AbortSignal.timeout(5_000),
    });

    expect(result.ok).toBe(false);
    expect(attempts).toBe(1);
    if (!result.ok) {
      expect(result.code).toBe(MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR);
      expect(result.diagnostics.attemptedMaxOutputTokens).toBe(
        MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS,
      );
      expect(result.diagnostics.retryAttemptedMaxOutputTokens).toBeUndefined();
    }
  });

  it("does not retry empty text that is not output-token exhaustion", async () => {
    let attempts = 0;
    const adapter: ModelProviderAdapter = {
      generateText: async () => {
        attempts += 1;
        return {
          text: undefined,
          finishReason: "stop" as const,
          providerFinishReason: "end_turn",
        };
      },
    };

    const result = await runModelProviderConnectivityProbe({
      adapter,
      provider: "ANTHROPIC",
      model: "claude-sonnet-5-5",
      signal: AbortSignal.timeout(5_000),
    });

    expect(result.ok).toBe(false);
    expect(attempts).toBe(1);
    if (!result.ok) {
      expect(result.diagnostics.validationFailureField).toBe("text");
    }
  });

  it("does not set probe-only provider reasoning overrides on requests", async () => {
    let requestKeys: string[] = [];
    const adapter: ModelProviderAdapter = {
      generateText: async (request) => {
        requestKeys = Object.keys(request);
        return { text: "ok", finishReason: "stop" as const };
      },
    };

    await runModelProviderConnectivityProbe({
      adapter,
      provider: "OPENAI",
      model: "gpt-test",
      signal: AbortSignal.timeout(5_000),
    });

    expect(requestKeys).not.toContain("connectivityProbe");
  });
});

function createBudgetTrackingAdapter(
  budgets: number[],
  behavior: (budget: number) => {
    readonly text: string;
    readonly finishReason: "stop";
  },
): ModelProviderAdapter {
  return {
    generateText: async (request) => {
      const budget =
        request.maxOutputTokens ??
        MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS;
      budgets.push(budget);
      return behavior(budget);
    },
  };
}

describe("MODEL_PROVIDER_CONNECTIVITY_PROBE_USER_MESSAGE", () => {
  it("stays short and deterministic", () => {
    expect(MODEL_PROVIDER_CONNECTIVITY_PROBE_USER_MESSAGE).toBe(
      "Reply with exactly: ok",
    );
  });
});
