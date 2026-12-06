import { MODEL_ERROR_CODES, type WorkspaceId } from "@osva-ai/contracts";
import { ModelGatewayError } from "@osva/model-gateway";
import { describe, expect, it } from "vitest";

import { resolveProviderConnectionCredential } from "../src/resolve-connection-credential.js";

const WORKSPACE = "ws-cred" as WorkspaceId;
const ENV_SECRET = "sk-env-provider-key";
const INFRASTRUCTURE_SECRET = "postgres://db-secret";
const OPENAI_GRANT = {
  grants: [
    {
      workspaceId: WORKSPACE,
      purpose: "MODEL_PROVIDER" as const,
      provider: "OPENAI",
      envName: "OPENAI_API_KEY",
    },
  ],
  legacyUnscoped: false,
};

describe("resolveProviderConnectionCredential", () => {
  it("does not send the process provider key to a custom endpoint", async () => {
    const resolved = resolveProviderConnectionCredential({
      workspaceId: WORKSPACE,
      provider: "OPENAI",
      endpoint: { baseUrl: "http://127.0.0.1:9/v1" },
      credentialRef: undefined,
      purpose: "MODEL_PROVIDER_EXECUTION",
      secretResolver: { resolve: async () => ENV_SECRET },
      envApiKeys: { OPENAI: ENV_SECRET },
    });

    await expect(resolved).rejects.toBeInstanceOf(ModelGatewayError);
    await expect(resolved).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
    });
    await expect(resolved).rejects.not.toThrow(ENV_SECRET);
  });

  it("does not fall back to the process provider key when a custom endpoint is authorized", async () => {
    let resolved = false;
    await expect(
      resolveProviderConnectionCredential({
        workspaceId: WORKSPACE,
        provider: "OPENAI",
        endpoint: {
          baseUrl: "http://127.0.0.1:9/v1",
          authorizeCredentialUse: true,
          allowPrivateNetworks: false,
        },
        credentialRef: undefined,
        purpose: "MODEL_PROVIDER_CONNECTIVITY_TEST",
        secretResolver: {
          resolve: async () => {
            resolved = true;
            return ENV_SECRET;
          },
        },
        envApiKeys: { OPENAI: ENV_SECRET },
      }),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_PROVIDER_UNAVAILABLE,
    });
    expect(resolved).toBe(false);
  });

  it("rejects infrastructure environment names and resolves an allowlisted provider key", async () => {
    await expect(
      resolveProviderConnectionCredential({
        workspaceId: WORKSPACE,
        provider: "OPENAI",
        endpoint: undefined,
        credentialRef: { key: "OSVA_DATABASE_URL" },
        purpose: "MODEL_PROVIDER_EXECUTION",
        secretResolver: { resolve: async () => INFRASTRUCTURE_SECRET },
        envApiKeys: {},
      }),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
    });

    await expect(
      resolveProviderConnectionCredential({
        workspaceId: WORKSPACE,
        provider: "OPENAI",
        endpoint: undefined,
        credentialRef: { key: "OPENAI_API_KEY" },
        purpose: "MODEL_PROVIDER_EXECUTION",
        secretResolver: { resolve: async () => ENV_SECRET },
        envApiKeys: {},
        externalSecretAuthorization: OPENAI_GRANT,
      }),
    ).resolves.toBe(ENV_SECRET);
  });

  it("does not resolve a provider key for another workspace or provider", async () => {
    await expect(
      resolveProviderConnectionCredential({
        workspaceId: "ws-other" as WorkspaceId,
        provider: "OPENAI",
        endpoint: undefined,
        credentialRef: { key: "OPENAI_API_KEY" },
        purpose: "MODEL_PROVIDER_EXECUTION",
        secretResolver: { resolve: async () => ENV_SECRET },
        envApiKeys: { OPENAI: ENV_SECRET },
        externalSecretAuthorization: OPENAI_GRANT,
      }),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
    });

    await expect(
      resolveProviderConnectionCredential({
        workspaceId: WORKSPACE,
        provider: "ANTHROPIC",
        endpoint: undefined,
        credentialRef: { key: "OPENAI_API_KEY" },
        purpose: "MODEL_PROVIDER_EXECUTION",
        secretResolver: { resolve: async () => ENV_SECRET },
        envApiKeys: { ANTHROPIC: ENV_SECRET },
        externalSecretAuthorization: OPENAI_GRANT,
      }),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
    });
  });
});
