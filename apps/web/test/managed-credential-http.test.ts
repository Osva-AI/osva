import type { ApiKeyId } from "@osva-ai/contracts";
import { COMMUNITY_EDITION_ROLES } from "@osva-ai/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { authorizationHeader, seedTestApiKey } from "./test-web.js";
import {
  closeServers,
  createTwoWorkspaceHarness,
  expectForbidden,
  expectNotFound,
  expectUnauthorized,
  fetchV1,
} from "./two-workspace-harness.js";

const SECRET = "sk-http-managed-credential";
const ROTATED = "sk-http-managed-credential-rotated";

describe("managed credential http", () => {
  const servers: import("node:http").Server[] = [];

  afterEach(async () => {
    await closeServers(servers);
  });

  it("accepts a secret and returns only metadata", async () => {
    const harness = await createTwoWorkspaceHarness(servers);
    const created = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: harness.authA,
      body: {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
        idempotencyKey: "create-http-1",
      },
    });

    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain(SECRET);
    const body = created.body as {
      credential: { id: string; status: string; currentVersion: number };
      version: { id: string; keyId: string };
    };
    expect(body.credential.status).toBe("ACTIVE");
    expect(body.credential.currentVersion).toBe(1);
    expect(body.version.keyId).toBe("test-1");

    const replay = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: harness.authA,
      body: {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
        idempotencyKey: "create-http-1",
      },
    });
    expect(replay.status).toBe(200);
    expect((replay.body as { credential: { id: string } }).credential.id).toBe(
      body.credential.id,
    );
    expect(JSON.stringify(replay.body)).not.toContain(SECRET);

    const conflict = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: harness.authA,
      body: {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: ROTATED,
        idempotencyKey: "create-http-1",
      },
    });
    expect(conflict.status).toBe(409);
    expect(JSON.stringify(conflict.body)).not.toContain(SECRET);
    expect(JSON.stringify(conflict.body)).not.toContain(ROTATED);

    const listed = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      headers: harness.authA,
    });
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body)).not.toContain(SECRET);

    const item = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${body.credential.id}`,
      { headers: harness.authA },
    );
    expect(item.status).toBe(200);
    expect(JSON.stringify(item.body)).not.toContain(SECRET);

    const crossWorkspace = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${body.credential.id}`,
      { headers: harness.authB },
    );
    expectNotFound(crossWorkspace);
    expect(JSON.stringify(crossWorkspace.body)).not.toContain(SECRET);
  });

  it("rejects unauthenticated, unauthorized, and invalid submissions without echoing the secret", async () => {
    const harness = await createTwoWorkspaceHarness(servers);
    const viewer = await seedTestApiKey({
      apiKeys: harness.ctx.apiKeys,
      workspaceId: harness.ctx.workspaceId,
      role: COMMUNITY_EDITION_ROLES.VIEWER,
      apiKeyId: "ak-mcred-viewer" as ApiKeyId,
    });

    const unauthenticated = await fetchV1(
      `${harness.origin}/v1/managed-credentials`,
      {
        method: "POST",
        body: {
          name: "OpenAI",
          purpose: "PROVIDER_API_KEY",
          provider: "OPENAI",
          secret: SECRET,
        },
      },
    );
    expectUnauthorized(unauthenticated);
    expect(JSON.stringify(unauthenticated.body)).not.toContain(SECRET);

    const denied = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: authorizationHeader(viewer.plaintextToken),
      body: {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    });
    expectForbidden(denied);
    expect(JSON.stringify(denied.body)).not.toContain(SECRET);

    const invalid = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: harness.authA,
      body: {
        name: "",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ status: "invalid_request" });
    expect(JSON.stringify(invalid.body)).not.toContain(SECRET);
  });

  it("rotates and revokes without returning the secret", async () => {
    const harness = await createTwoWorkspaceHarness(servers);
    const created = await fetchV1(`${harness.origin}/v1/managed-credentials`, {
      method: "POST",
      headers: harness.authA,
      body: {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    });
    const credentialId = (created.body as { credential: { id: string } })
      .credential.id;

    const rotated = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${credentialId}/versions`,
      {
        method: "POST",
        headers: harness.authA,
        body: { secret: ROTATED },
      },
    );
    expect(rotated.status).toBe(201);
    expect(
      (rotated.body as { credential: { currentVersion: number } }).credential
        .currentVersion,
    ).toBe(2);
    expect(JSON.stringify(rotated.body)).not.toContain(SECRET);
    expect(JSON.stringify(rotated.body)).not.toContain(ROTATED);

    const disabled = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${credentialId}/disable`,
      { method: "POST", headers: harness.authA, body: {} },
    );
    expect(disabled.status).toBe(200);
    expect(
      (disabled.body as { credential: { status: string } }).credential.status,
    ).toBe("DISABLED");

    const enabled = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${credentialId}/enable`,
      { method: "POST", headers: harness.authA, body: {} },
    );
    expect(
      (enabled.body as { credential: { status: string } }).credential.status,
    ).toBe("ACTIVE");

    const revoked = await fetchV1(
      `${harness.origin}/v1/managed-credentials/${credentialId}/revoke`,
      { method: "POST", headers: harness.authA, body: {} },
    );
    expect(
      (revoked.body as { credential: { status: string } }).credential.status,
    ).toBe("REVOKED");
    expect(JSON.stringify(revoked.body)).not.toContain(ROTATED);
  });
});
