import type {
  ModelProviderConnectionId,
  ModelProviderConnectionVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { MODEL_ERROR_CODES } from "@osva-ai/contracts";
import type {
  ModelProviderConnection,
  ModelProviderConnectionRepository,
  ModelProviderConnectionVersion,
} from "@osva/domain";
import { afterEach, describe, expect, it } from "vitest";

import { startFakeAnthropicMessagesServer } from "../../model-anthropic/test/fake-anthropic-server.js";
import { MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS } from "../src/model-provider-connectivity-probe.js";
import { ModelProviderConnectionResolver } from "../src/model-provider-connection-resolver.js";

const servers: Array<{ close(): Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("Anthropic connectivity probe", () => {
  it("passes when the provider returns text within the probe output budget", async () => {
    const server = await startFakeAnthropicMessagesServer();
    servers.push(server);

    const resolver = createResolver(server.origin);
    const result = await resolver.testConnection({
      connection: anthropicConnection(),
      version: anthropicVersion(server.origin),
      model: "claude-sonnet-5-5",
    });

    expect(result).toMatchObject({ status: "READY" });
    expect(server.requests).toHaveLength(1);
    const body = server.requests[0]?.body as {
      max_tokens?: number;
      thinking?: unknown;
      reasoning?: unknown;
      reasoning_effort?: unknown;
    };
    expect(body.max_tokens).toBe(
      MODEL_PROVIDER_CONNECTIVITY_PROBE_MAX_OUTPUT_TOKENS,
    );
    expect(body.thinking).toBeUndefined();
    expect(body.reasoning).toBeUndefined();
    expect(body.reasoning_effort).toBeUndefined();
  });

  it("classifies one-token budget truncation as insufficient output", async () => {
    const server = await startFakeAnthropicMessagesServer();
    servers.push(server);

    const resolver = createResolver(server.origin);
    const { AnthropicProviderAdapter } =
      await import("@osva/adapters-model-anthropic");
    const adapter = new AnthropicProviderAdapter({
      apiKey: "test-key",
      baseURL: server.origin,
      maxRetries: 0,
    });

    await expect(
      adapter.generateText({
        model: "claude-sonnet-5-5",
        messages: [{ role: "user", content: "Reply with exactly: ok" }],
        maxOutputTokens: 1,
      }),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
    });

    const failing = await resolver.testConnection({
      connection: anthropicConnection(),
      version: anthropicVersion(server.origin),
      model: "claude-sonnet-5-5",
    });
    expect(failing.status).toBe("READY");
  });
});

function createResolver(origin: string): ModelProviderConnectionResolver {
  const workspaceId = "ws_test" as WorkspaceId;
  const connectionVersion = anthropicVersion(origin);
  const connection = anthropicConnection();

  const connections: Pick<
    ModelProviderConnectionRepository,
    "findConnectionVersionById" | "findConnectionByWorkspaceAndId"
  > = {
    findConnectionVersionById: async () => connectionVersion,
    findConnectionByWorkspaceAndId: async () => connection,
  };

  return new ModelProviderConnectionResolver({
    connections: connections as ModelProviderConnectionRepository,
    modelProfiles: {} as never,
    secretResolver: {
      resolve: async () => "test-key",
    },
    legacyProviders: {},
    policy: { envApiKeys: { ANTHROPIC: "env-fallback-key" } },
    externalSecretAuthorization: {
      grants: [
        {
          workspaceId,
          purpose: "MODEL_PROVIDER",
          provider: "ANTHROPIC",
          envName: "ANTHROPIC_API_KEY",
        },
      ],
      legacyUnscoped: false,
    },
  });
}

function anthropicConnection(): ModelProviderConnection {
  return {
    id: "mpc_probe" as ModelProviderConnectionId,
    workspaceId: "ws_test" as WorkspaceId,
    key: "anthropic",
    name: "Anthropic",
    provider: "ANTHROPIC",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function anthropicVersion(origin: string): ModelProviderConnectionVersion {
  return {
    id: "mpcv_probe" as ModelProviderConnectionVersionId,
    connectionId: "mpc_probe" as ModelProviderConnectionId,
    version: 1,
    endpoint: {
      baseUrl: origin,
      allowPrivateNetworks: true,
      authorizeCredentialUse: true,
    },
    credentialRef: { key: "ANTHROPIC_API_KEY" },
    createdAt: new Date(),
  };
}
