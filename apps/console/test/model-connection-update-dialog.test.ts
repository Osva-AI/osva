import { describe, expect, it } from "vitest";

import { endpointForAppend } from "../src/client/components/models/model-connection-update-dialog.js";

describe("endpointForAppend", () => {
  it("preserves the latest custom endpoint when the operator only rotates the API key", () => {
    expect(
      endpointForAppend({
        latestVersion: {
          endpoint: {
            baseUrl: "http://127.0.0.1:9/fake-openai",
            allowPrivateNetworks: true,
            authorizeCredentialUse: true,
          },
        } as never,
        baseUrlInput: "",
        allowPrivateInput: false,
      }),
    ).toEqual({
      baseUrl: "http://127.0.0.1:9/fake-openai",
      allowPrivateNetworks: true,
      authorizeCredentialUse: true,
    });
  });

  it("uses the edited endpoint when the operator changes the custom API base URL", () => {
    expect(
      endpointForAppend({
        latestVersion: {
          endpoint: {
            baseUrl: "http://old.example/v1",
            allowPrivateNetworks: true,
            authorizeCredentialUse: true,
          },
        } as never,
        baseUrlInput: "http://new.example/v1",
        allowPrivateInput: true,
      }),
    ).toEqual({
      baseUrl: "http://new.example/v1",
      allowPrivateNetworks: true,
      authorizeCredentialUse: true,
    });
  });
});
