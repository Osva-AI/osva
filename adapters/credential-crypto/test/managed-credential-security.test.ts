import { randomBytes } from "node:crypto";

import type {
  ApiKeyId,
  CommunityEditionRole,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  AUTHENTICATION_METHODS,
  COMMUNITY_EDITION_ROLES,
} from "@osva-ai/contracts";
import { MemoryManagedCredentialRepository } from "@osva/adapters-memory";
import {
  CredentialEncryptionUnavailableError,
  ManagedCredentialApplication,
  ManagedCredentialLifecycleError,
  ManagedCredentialNotFoundError,
  PermissionDeniedError,
  ProviderCredentialEndpointRejectedError,
  ResolveManagedProviderCredential,
  type ControlPlaneScope,
  type SecurityAuditEvent,
  type SecurityAuditEventRepository,
} from "@osva/domain";
import { describe, expect, it } from "vitest";

import { AesGcmCredentialEncryptor } from "../src/aes-gcm-credential-encryptor.js";

const WS_A = "ws-a" as WorkspaceId;
const WS_B = "ws-b" as WorkspaceId;
const SECRET = "sk-managed-plaintext-value";

function scope(
  workspaceId: WorkspaceId,
  role: CommunityEditionRole,
): ControlPlaneScope {
  return {
    principal: {
      subjectId: "test-api-key" as ApiKeyId,
      workspaceId,
      role,
      authenticationMethod: AUTHENTICATION_METHODS.API_KEY,
    },
  };
}

function harness(encryptor?: AesGcmCredentialEncryptor) {
  const credentials = new MemoryManagedCredentialRepository();
  const audits: SecurityAuditEvent[] = [];
  const securityAuditEvents: SecurityAuditEventRepository = {
    async append(event) {
      audits.push(event);
    },
    async listForWorkspace() {
      return audits;
    },
  };
  let next = 0;
  const ids = { createId: () => `id-${String((next += 1))}` };
  const clock = { now: () => new Date("2026-12-04T00:00:00.000Z") };
  const cipher =
    encryptor ??
    new AesGcmCredentialEncryptor({ keyId: "local-1", key: randomBytes(32) });
  const application = new ManagedCredentialApplication({
    credentials,
    encryptor: cipher,
    securityAuditEvents,
    clock,
    ids,
  });
  const resolver = new ResolveManagedProviderCredential({
    credentials,
    encryptor: cipher,
    securityAuditEvents,
    clock,
    ids,
  });
  return { credentials, audits, application, resolver, cipher };
}

describe("managed credential security", () => {
  it("stores no plaintext in metadata, audit, or persisted fields", async () => {
    const { application, credentials, audits, resolver } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    const serialized = JSON.stringify({
      created,
      audits,
      repositoryAudits: credentials.auditEvents,
    });
    expect(serialized).not.toContain(SECRET);
    const record = await credentials.findVersion(
      WS_A,
      created.credential.id,
      created.version.id,
    );
    expect(record?.version.ciphertext.toString("utf8")).not.toContain(SECRET);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe(SECRET);
  });

  it("rejects unauthorized create, cross-workspace reads, and revoked resolution", async () => {
    const { application, resolver } = harness();
    await expect(
      application.create(scope(WS_A, COMMUNITY_EDITION_ROLES.VIEWER), {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    await expect(
      application.get(
        scope(WS_B, COMMUNITY_EDITION_ROLES.ADMIN),
        created.credential.id,
      ),
    ).rejects.toBeInstanceOf(ManagedCredentialNotFoundError);

    await application.revoke(
      scope(WS_A, COMMUNITY_EDITION_ROLES.ADMIN),
      created.credential.id,
    );
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ManagedCredentialLifecycleError);
  });

  it("keeps an existing credential version bound after rotation", async () => {
    const { application, resolver } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    const rotated = await application.rotate(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        credentialId: created.credential.id,
        secret: "sk-rotated-value",
      },
    );
    expect(rotated.version.id).not.toBe(created.version.id);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe(SECRET);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: rotated.credential.id,
        credentialVersionId: rotated.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe("sk-rotated-value");
  });

  it("rejects custom endpoint use unless the credential grants it", async () => {
    const { application, resolver } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: {
          baseUrl: "https://attacker.example/v1",
          authorizeCredentialUse: true,
        },
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ProviderCredentialEndpointRejectedError);
  });

  it("resolves a credential only for its approved destination", async () => {
    const { application, resolver, audits } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.ADMIN),
      {
        name: "Gateway",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
        allowsCustomEndpoints: true,
        approvedCustomEndpoint: "https://Gateway.Example:443/v1/",
      },
    );
    expect(created.version.approvedCustomEndpoint).toBe(
      "https://gateway.example/v1",
    );
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: {
          baseUrl: "https://gateway.example/v1",
          authorizeCredentialUse: true,
        },
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe(SECRET);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "ANTHROPIC",
        endpoint: {
          baseUrl: "https://gateway.example/v1",
          authorizeCredentialUse: true,
        },
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ManagedCredentialLifecycleError);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: {
          baseUrl: "https://other.example/v1",
          authorizeCredentialUse: true,
        },
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ProviderCredentialEndpointRejectedError);
    expect(JSON.stringify(audits)).not.toContain(SECRET);
  });

  it("revokes one version without invalidating its replacement", async () => {
    const { application, resolver, credentials } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    const rotated = await application.rotate(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        credentialId: created.credential.id,
        secret: "sk-rotated-value",
      },
    );
    const revoked = await application.revokeVersion(
      scope(WS_A, COMMUNITY_EDITION_ROLES.ADMIN),
      created.credential.id,
      created.version.id,
    );
    expect(revoked.status).toBe("REVOKED");
    expect(JSON.stringify(credentials.auditEvents)).toContain(
      created.version.id,
    );
    expect(JSON.stringify(credentials.auditEvents)).not.toContain(SECRET);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ManagedCredentialLifecycleError);
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: rotated.credential.id,
        credentialVersionId: rotated.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).resolves.toBe("sk-rotated-value");
  });

  it("does not resolve a disabled credential", async () => {
    const { application, resolver } = harness();
    const created = await application.create(
      scope(WS_A, COMMUNITY_EDITION_ROLES.EDITOR),
      {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      },
    );
    await application.disable(
      scope(WS_A, COMMUNITY_EDITION_ROLES.ADMIN),
      created.credential.id,
    );
    await expect(
      resolver.resolve({
        workspaceId: WS_A,
        credentialId: created.credential.id,
        credentialVersionId: created.version.id,
        provider: "OPENAI",
        endpoint: undefined,
        purpose: "MODEL_PROVIDER_EXECUTION",
      }),
    ).rejects.toBeInstanceOf(ManagedCredentialLifecycleError);
  });

  it("fails closed when encryption is not configured", async () => {
    const credentials = new MemoryManagedCredentialRepository();
    const application = new ManagedCredentialApplication({
      credentials,
      encryptor: undefined,
      securityAuditEvents: {
        async append() {},
        async listForWorkspace() {
          return [];
        },
      },
      clock: { now: () => new Date() },
      ids: { createId: () => "id-1" },
    });
    await expect(
      application.create(scope(WS_A, COMMUNITY_EDITION_ROLES.ADMIN), {
        name: "OpenAI",
        purpose: "PROVIDER_API_KEY",
        provider: "OPENAI",
        secret: SECRET,
      }),
    ).rejects.toBeInstanceOf(CredentialEncryptionUnavailableError);
  });
});
