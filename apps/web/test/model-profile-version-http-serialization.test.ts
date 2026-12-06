import { describe, expect, it } from "vitest";

import { modelProfileVersionListResourceSchema } from "@osva-ai/contracts/schemas";

describe("model profile version list serialization", () => {
  it("accepts verification diagnostics with only public fields", () => {
    const parsed = modelProfileVersionListResourceSchema.parse({
      versions: [
        {
          id: "mpv_1",
          modelProfileId: "mp_1",
          version: 1,
          provider: "OPENAI",
          model: "gpt-4o",
          createdAt: "2026-01-01T00:00:00.000Z",
          verification: {
            outcome: "FAILED",
            checkedAt: "2026-01-01T00:01:00.000Z",
            failureCode: "MODEL_AUTHENTICATION_ERROR",
            diagnostics: {
              summary: "Authentication failed.",
              providerCode: "MODEL_AUTHENTICATION_ERROR",
            },
            bindingConnectionVersionId: "mpcv_1",
            appliesToCurrentBinding: true,
            credentialUsable: true,
          },
        },
      ],
    });
    expect(parsed.versions).toHaveLength(1);
  });

  it("rejects persisted probe fields in diagnostics", () => {
    expect(() =>
      modelProfileVersionListResourceSchema.parse({
        versions: [
          {
            id: "mpv_1",
            modelProfileId: "mp_1",
            version: 1,
            provider: "OPENAI",
            model: "gpt-4o",
            createdAt: "2026-01-01T00:00:00.000Z",
            verification: {
              outcome: "FAILED",
              checkedAt: "2026-01-01T00:01:00.000Z",
              diagnostics: {
                summary: "Failed.",
                providerHttpStatus: 401,
              },
              bindingConnectionVersionId: "mpcv_1",
              appliesToCurrentBinding: true,
              credentialUsable: true,
            },
          },
        ],
      }),
    ).toThrow();
  });
});
