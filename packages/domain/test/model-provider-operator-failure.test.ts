import { describe, expect, it } from "vitest";

import { MODEL_ERROR_CODES } from "@osva-ai/contracts";

import {
  classifyProviderOperatorFailure,
  parseSanitizedProviderErrorBody,
} from "../src/model-provider-operator-failure.js";

describe("model provider operator failure classification", () => {
  it("maps documented OpenAI invalid_api_key without using HTTP status alone", () => {
    const kind = classifyProviderOperatorFailure({
      provider: "OPENAI",
      httpStatus: 401,
      providerErrorType: "invalid_request_error",
      providerErrorCode: "invalid_api_key",
    });
    expect(kind).toBe("api_key_invalid");
  });

  it("maps documented expired key codes only when provider reports them", () => {
    const kind = classifyProviderOperatorFailure({
      provider: "OPENAI",
      httpStatus: 401,
      providerErrorCode: "api_key_expired",
    });
    expect(kind).toBe("api_key_expired");
  });

  it("does not infer expiration from bare 401", () => {
    const kind = classifyProviderOperatorFailure({
      provider: "OPENAI",
      httpStatus: 401,
    });
    expect(kind).toBe("credential_rejected");
    expect(kind).not.toBe("api_key_expired");
  });

  it("maps OSVA model error codes for connectivity", () => {
    expect(
      classifyProviderOperatorFailure({
        modelErrorCode: MODEL_ERROR_CODES.MODEL_NOT_FOUND,
      }),
    ).toBe("model_not_found");
    expect(
      classifyProviderOperatorFailure({
        modelErrorCode: MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED,
      }),
    ).toBe("quota_exhausted");
  });

  it("parses sanitized provider error tokens only", () => {
    expect(
      parseSanitizedProviderErrorBody({
        error: {
          type: "rate_limit_error",
          code: "rate_limit_exceeded",
          message: "secret sk-abc should never surface",
        },
      }),
    ).toEqual({
      providerErrorType: "rate_limit_error",
      providerErrorCode: "rate_limit_exceeded",
    });
  });
});
