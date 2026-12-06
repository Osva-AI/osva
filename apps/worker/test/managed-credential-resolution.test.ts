import http from "node:http";
import { randomBytes } from "node:crypto";

import type {
  ApiKeyId,
  CommunityEditionRole,
  ManagedCredentialVersionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  AUTHENTICATION_METHODS,
  COMMUNITY_EDITION_ROLES,
  MODEL_ERROR_CODES,
  PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES,
} from "@osva-ai/contracts";
import { AesGcmCredentialEncryptor } from "@osva/adapters-credential-crypto";
import { MemoryManagedCredentialRepository } from "@osva/adapters-memory";
import {
  pinnedProviderCredentialFetch,
  resolveProviderConnectionCredential,
} from "@osva/adapters-model-provider-connectivity";
import {
  ManagedCredentialApplication,
  ResolveManagedProviderCredential,
  type ControlPlaneScope,
  type SecurityAuditEventRepository,
} from "@osva/domain";
import { ModelGatewayError } from "@osva/model-gateway";
import { OutboundNetworkPolicyError } from "@osva/outbound-network";
import { describe, expect, it } from "vitest";

import { createBatchInferenceProviderAdapter } from "../src/batch-inference-adapter-factory.js";

const WORKSPACE = "ws-worker-cred" as WorkspaceId;
const SECRET = "sk-worker-managed-credential";
const ROTATED = "sk-worker-managed-credential-rotated";

function scope(role: CommunityEditionRole): ControlPlaneScope {
  return {
    principal: {
      subjectId: "ak-worker-cred" as ApiKeyId,
      workspaceId: WORKSPACE,
      role,
      authenticationMethod: AUTHENTICATION_METHODS.API_KEY,
    },
  };
}

function errorChainHasRedirectRejection(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (
      current instanceof OutboundNetworkPolicyError ||
      current.message.includes("redirects are not permitted")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

function listen(
  handler: http.RequestListener,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("test server did not bind"));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${String(address.port)}`,
        close: () =>
          new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}

describe("worker managed credential resolution", () => {
  it("resolves the pinned version for execution and connectivity tests", async () => {
    const credentials = new MemoryManagedCredentialRepository();
    const audits: SecurityAuditEventRepository = {
      async append() {},
      async listForWorkspace() {
        return [];
      },
    };
    let next = 0;
    const ids = { createId: () => `mcred-${String((next += 1))}` };
    const clock = { now: () => new Date("2026-12-04T00:00:00.000Z") };
    const encryptor = new AesGcmCredentialEncryptor({
      keyId: "local-1",
      key: randomBytes(32),
    });
    const application = new ManagedCredentialApplication({
      credentials,
      encryptor,
      securityAuditEvents: audits,
      clock,
      ids,
    });
    const managedCredentials = new ResolveManagedProviderCredential({
      credentials,
      encryptor,
      securityAuditEvents: audits,
      clock,
      ids,
    });
    const created = await application.create(
      scope(COMMUNITY_EDITION_ROLES.ADMIN),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
        allowsCustomEndpoints: true,
        approvedCustomEndpoint: "https://gateway.example/v1",
      },
    );
    const rotated = await application.rotate(
      scope(COMMUNITY_EDITION_ROLES.EDITOR),
      { credentialId: created.credential.id, secret: ROTATED },
    );

    const resolve = (
      versionId: string,
      purpose: "MODEL_PROVIDER_EXECUTION" | "MODEL_PROVIDER_CONNECTIVITY_TEST",
    ) =>
      resolveProviderConnectionCredential({
        workspaceId: WORKSPACE,
        provider: "OPENAI",
        endpoint: undefined,
        credentialRef: {
          key: "managed",
          source: "managed",
          credentialId: created.credential.id,
          credentialVersionId: versionId as ManagedCredentialVersionId,
        },
        purpose,
        secretResolver: { resolve: async () => "unused" },
        envApiKeys: { OPENAI: "sk-should-not-be-used" },
        managedCredentials,
      });

    await expect(
      resolve(
        created.version.id,
        PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_EXECUTION,
      ),
    ).resolves.toBe(SECRET);
    await expect(
      resolve(
        rotated.version.id,
        PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_CONNECTIVITY_TEST,
      ),
    ).resolves.toBe(ROTATED);
    await expect(
      resolve(
        "missing-version",
        PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_EXECUTION,
      ),
    ).rejects.toBeInstanceOf(ModelGatewayError);
    await expect(
      resolve(
        "missing-version",
        PROVIDER_CREDENTIAL_RESOLUTION_PURPOSES.MODEL_PROVIDER_EXECUTION,
      ),
    ).rejects.toMatchObject({
      code: MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
    });
  });

  it("does not follow a redirect with the provider credential", async () => {
    const leak: string[] = [];
    const leakServer = await listen((request, response) => {
      leak.push(request.headers.authorization ?? "");
      response.writeHead(200);
      response.end("no");
    });
    const originHits: string[] = [];
    const origin = await listen((request, response) => {
      originHits.push(request.headers.authorization ?? "");
      response.writeHead(302, { location: `${leakServer.url}/steal` });
      response.end();
    });

    try {
      const fetchImpl = await pinnedProviderCredentialFetch({
        provider: "OPENAI",
        endpoint: {
          baseUrl: `${origin.url}/v1`,
          authorizeCredentialUse: true,
          allowPrivateNetworks: true,
        },
      });
      const adapter = createBatchInferenceProviderAdapter({
        provider: "OPENAI",
        apiKey: SECRET,
        baseURL: `${origin.url}/v1`,
        fetch: fetchImpl,
      });

      let thrown: unknown;
      try {
        await adapter.submit({
          provider: "OPENAI",
          providerModelId: "gpt-test",
          items: [
            {
              itemId: "item-1" as never,
              providerCorrelationId: "item-1" as never,
              input: {
                messages: [{ role: "user", content: "ping" }],
              },
            },
          ],
        });
      } catch (error) {
        thrown = error;
      }
      expect(errorChainHasRedirectRejection(thrown)).toBe(true);
      expect(originHits.length).toBeGreaterThan(0);
      expect(originHits.every((header) => header.includes(SECRET))).toBe(true);
      expect(leak).toEqual([]);
    } finally {
      await origin.close();
      await leakServer.close();
    }
  });
});
