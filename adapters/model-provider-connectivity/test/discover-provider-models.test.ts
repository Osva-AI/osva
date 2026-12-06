import { describe, expect, it } from "vitest";

import {
  ProviderModelCatalogCache,
  ProviderModelDiscoveryError,
  discoverProviderModels,
  providerModelCatalogCacheKey,
} from "../src/discover-provider-models.js";

const SECRET = "sk-test-discovery-secret";

describe("discoverProviderModels", () => {
  it("lists OpenAI models without putting the key in the URL", async () => {
    const seen: Array<{ url: string; authorization?: string }> = [];
    const catalog = await discoverProviderModels({
      provider: "OPENAI",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async (url, init) => {
        const headers = new Headers(init?.headers);
        seen.push({
          url: String(url),
          authorization: headers.get("authorization") ?? undefined,
        });
        return Response.json({
          data: [{ id: "gpt-4o" }, { id: "gpt-4o-mini" }],
        });
      },
    });

    expect(seen[0]?.url).toBe("https://api.openai.com/v1/models");
    expect(seen[0]?.url).not.toContain(SECRET);
    expect(seen[0]?.authorization).toBe(`Bearer ${SECRET}`);
    expect(catalog.models.map((model) => model.id)).toEqual([
      "gpt-4o",
      "gpt-4o-mini",
    ]);
    expect(catalog.inferenceVerified).toBe(false);
    expect(catalog.models[0]?.capabilities).toBeUndefined();
  });

  it("follows Anthropic pagination and keeps the key out of the URL", async () => {
    const urls: string[] = [];
    const catalog = await discoverProviderModels({
      provider: "ANTHROPIC",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async (url, init) => {
        const target = String(url);
        urls.push(target);
        const headers = new Headers(init?.headers);
        expect(headers.get("x-api-key")).toBe(SECRET);
        expect(headers.get("authorization")).toBe(`Bearer ${SECRET}`);
        expect(headers.get("anthropic-version")).toBeTruthy();
        expect(target).not.toContain(SECRET);
        if (!target.includes("after_id")) {
          return Response.json({
            data: [{ id: "claude-a", display_name: "Claude A" }],
            has_more: true,
            last_id: "claude-a",
          });
        }
        return Response.json({
          data: [{ id: "claude-b", display_name: "Claude B" }],
          has_more: false,
        });
      },
    });

    expect(urls[1]).toContain("after_id=claude-a");
    expect(catalog.models.map((model) => model.displayName)).toEqual([
      "Claude A",
      "Claude B",
    ]);
  });

  it("follows Gemini pagination with a bounded page size", async () => {
    const urls: string[] = [];
    const catalog = await discoverProviderModels({
      provider: "GOOGLE_GEMINI",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async (url, init) => {
        const target = String(url);
        urls.push(target);
        const headers = new Headers(init?.headers);
        expect(headers.get("x-goog-api-key")).toBe(SECRET);
        if (!target.includes("pageToken=page-2")) {
          return Response.json({
            models: [
              {
                name: "models/gemini-page-1",
                displayName: "Page 1",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
            nextPageToken: "page-2",
          });
        }
        return Response.json({
          models: [
            {
              name: "models/gemini-page-2",
              displayName: "Page 2",
              supportedGenerationMethods: ["generateContent"],
            },
          ],
        });
      },
    });
    expect(urls.length).toBe(2);
    expect(urls[0]).toContain("pageSize=");
    expect(urls[1]).toContain("pageToken=page-2");
    expect(catalog.models.map((model) => model.id)).toEqual([
      "gemini-page-1",
      "gemini-page-2",
    ]);
  });

  it("sends the Gemini key as a header and reads display names", async () => {
    let requestUrl = "";
    const catalog = await discoverProviderModels({
      provider: "GOOGLE_GEMINI",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async (url, init) => {
        requestUrl = String(url);
        const headers = new Headers(init?.headers);
        expect(headers.get("x-goog-api-key")).toBe(SECRET);
        expect(requestUrl).not.toContain(SECRET);
        return Response.json({
          models: [
            {
              name: "models/gemini-2.0-flash",
              displayName: "Gemini 2.0 Flash",
              supportedGenerationMethods: ["generateContent"],
            },
          ],
        });
      },
    });

    expect(
      requestUrl.startsWith(
        "https://generativelanguage.googleapis.com/v1beta/models",
      ),
    ).toBe(true);
    expect(catalog.models[0]).toMatchObject({
      id: "gemini-2.0-flash",
      displayName: "Gemini 2.0 Flash",
      capabilities: ["generate_text"],
    });
  });

  it("classifies invalid_api_key discovery responses without exposing body text", async () => {
    const discovered = discoverProviderModels({
      provider: "OPENAI",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async () =>
        Response.json(
          {
            error: {
              type: "invalid_request_error",
              code: "invalid_api_key",
              message: "Incorrect API key provided: sk-secret",
            },
          },
          { status: 401 },
        ),
    });
    await expect(discovered).rejects.toMatchObject({
      code: "authentication_invalid",
    });
    await expect(discovered).rejects.toThrow(/rejected the API key/i);
  });

  it("reports an unsupported catalog for a custom gateway", async () => {
    const discovered = discoverProviderModels({
      provider: "OPENAI",
      apiKey: SECRET,
      endpoint: {
        baseUrl: "https://gateway.example.com/v1",
        authorizeCredentialUse: true,
      },
      fetchImpl: async () => new Response("missing", { status: 404 }),
    });
    await expect(discovered).rejects.toBeInstanceOf(
      ProviderModelDiscoveryError,
    );
    await expect(discovered).rejects.toMatchObject({
      code: "catalog_unsupported",
    });
  });

  it("caps the catalog at 200 models", async () => {
    const catalog = await discoverProviderModels({
      provider: "OPENAI",
      apiKey: SECRET,
      endpoint: undefined,
      fetchImpl: async () =>
        Response.json({
          data: Array.from({ length: 250 }, (_, index) => ({
            id: `model-${String(index)}`,
          })),
        }),
    });
    expect(catalog.models).toHaveLength(200);
    expect(catalog.truncated).toBe(true);
  });
});

describe("ProviderModelCatalogCache", () => {
  it("isolates catalogs by workspace, version, credential, and endpoint", () => {
    const cache = new ProviderModelCatalogCache();
    const catalog = {
      provider: "OPENAI" as const,
      models: [{ id: "gpt-4o" }],
      truncated: false,
      catalogVerified: true as const,
      inferenceVerified: false as const,
      fetchedAt: "2026-01-01T00:00:00.000Z",
    };
    const first = providerModelCatalogCacheKey({
      workspaceId: "ws-a",
      connectionVersionId: "ver-1",
      credentialIdentity: "managed:cred-v1",
      endpointIdentity: "official",
    });
    const otherWorkspace = providerModelCatalogCacheKey({
      workspaceId: "ws-b",
      connectionVersionId: "ver-1",
      credentialIdentity: "managed:cred-v1",
      endpointIdentity: "official",
    });
    cache.set(first, catalog, 1_000);
    expect(cache.get(first, 1_500)?.models[0]?.id).toBe("gpt-4o");
    expect(cache.get(otherWorkspace, 1_500)).toBeUndefined();
    expect(cache.get(first, 1_000 + 60_001)).toBeUndefined();
  });
});
