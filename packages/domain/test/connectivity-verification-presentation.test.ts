import { describe, expect, it } from "vitest";

import { toPublicModelConnectivityVerificationDiagnostics } from "../src/connectivity-verification-presentation.js";

describe("toPublicModelConnectivityVerificationDiagnostics", () => {
  it("returns only summary and providerCode for HTTP contracts", () => {
    expect(
      toPublicModelConnectivityVerificationDiagnostics({
        summary: "Provider rejected the request.",
        providerCode: "MODEL_AUTHENTICATION_ERROR",
        providerHttpStatus: 401,
        failureStage: "provider_request",
        durationMs: 42,
        contentBlockTypes: ["text"],
      }),
    ).toEqual({
      summary: "Provider rejected the request.",
      providerCode: "MODEL_AUTHENTICATION_ERROR",
    });
  });

  it("returns undefined when no public fields are present", () => {
    expect(
      toPublicModelConnectivityVerificationDiagnostics({
        providerHttpStatus: 500,
        durationMs: 10,
      }),
    ).toBeUndefined();
  });
});
