import { describe, expect, it } from "vitest";

import { SecretNotFoundError } from "../src/errors.js";
import { ProcessEnvSecretResolver } from "../src/process-env-secret-resolver.js";

const WORKSPACE = "ws-a";

function grants(input: {
  readonly workspaceId?: string;
  readonly purpose: "MODEL_PROVIDER" | "CONNECTOR" | "RUNTIME";
  readonly provider?: string;
  readonly envName: string;
}): string {
  return JSON.stringify([
    {
      workspaceId: input.workspaceId ?? WORKSPACE,
      purpose: input.purpose,
      provider: input.provider ?? "*",
      envName: input.envName,
    },
  ]);
}

describe("ProcessEnvSecretResolver", () => {
  it("resolves an allowlisted environment value for an authorized workspace", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_ALLOWLIST: "OSVA_REMOTE_RUNTIME_TOKEN",
      OSVA_EXTERNAL_SECRET_GRANTS: grants({
        purpose: "RUNTIME",
        envName: "OSVA_REMOTE_RUNTIME_TOKEN",
      }),
      OSVA_REMOTE_RUNTIME_TOKEN: "secret-value",
    });
    await expect(
      resolver.resolve(
        { key: "OSVA_REMOTE_RUNTIME_TOKEN" },
        { workspaceId: WORKSPACE, purpose: "RUNTIME" },
      ),
    ).resolves.toBe("secret-value");
  });

  it("resolves a granted default provider key when no allowlist is configured", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_GRANTS: grants({
        purpose: "MODEL_PROVIDER",
        provider: "OPENAI",
        envName: "OPENAI_API_KEY",
      }),
      OPENAI_API_KEY: "sk-test",
    });
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        {
          workspaceId: WORKSPACE,
          purpose: "MODEL_PROVIDER",
          provider: "OPENAI",
        },
      ),
    ).resolves.toBe("sk-test");
  });

  it("denies a provider key used for another workspace, purpose, or provider", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_GRANTS: grants({
        purpose: "MODEL_PROVIDER",
        provider: "OPENAI",
        envName: "OPENAI_API_KEY",
      }),
      OPENAI_API_KEY: "sk-test",
    });
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        {
          workspaceId: "ws-b",
          purpose: "MODEL_PROVIDER",
          provider: "OPENAI",
        },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        { workspaceId: WORKSPACE, purpose: "CONNECTOR" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        { workspaceId: WORKSPACE, purpose: "RUNTIME" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        {
          workspaceId: WORKSPACE,
          purpose: "MODEL_PROVIDER",
          provider: "ANTHROPIC",
        },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve({ key: "OPENAI_API_KEY" }),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });

  it("does not resolve an environment name that is not allowlisted", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_DATABASE_URL: "postgres://secret",
    });
    await expect(
      resolver.resolve(
        { key: "OSVA_DATABASE_URL" },
        { workspaceId: WORKSPACE, purpose: "RUNTIME" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });

  it("does not let an allowlist entry override the infrastructure denylist", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_ALLOWLIST: "OSVA_DATABASE_URL,OPENAI_API_KEY",
      OSVA_EXTERNAL_SECRET_GRANTS: grants({
        purpose: "MODEL_PROVIDER",
        provider: "OPENAI",
        envName: "OPENAI_API_KEY",
      }),
      OSVA_DATABASE_URL: "postgres://secret",
      OPENAI_API_KEY: "sk-test",
    });
    await expect(
      resolver.resolve(
        { key: "OSVA_DATABASE_URL" },
        {
          workspaceId: WORKSPACE,
          purpose: "MODEL_PROVIDER",
          provider: "OPENAI",
        },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        {
          workspaceId: WORKSPACE,
          purpose: "MODEL_PROVIDER",
          provider: "OPENAI",
        },
      ),
    ).resolves.toBe("sk-test");
  });

  it("keeps an explicit legacy model-provider opt-in off connector and runtime paths", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED: "true",
      OPENAI_API_KEY: "sk-test",
    });
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        {
          workspaceId: "ws-other",
          purpose: "MODEL_PROVIDER",
          provider: "OPENAI",
        },
      ),
    ).resolves.toBe("sk-test");
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        { workspaceId: "ws-other", purpose: "CONNECTOR" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(
      resolver.resolve(
        { key: "OPENAI_API_KEY" },
        { workspaceId: "ws-other", purpose: "RUNTIME" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });

  it("rejects managed credential references", async () => {
    const resolver = new ProcessEnvSecretResolver({
      managed: "not-a-provider-key",
    });
    await expect(
      resolver.resolve({
        key: "managed",
        source: "managed",
        credentialId: "mcred_1",
        credentialVersionId: "mcredv_1",
      }),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });

  it("does not treat missing keys as empty credentials", async () => {
    const resolver = new ProcessEnvSecretResolver({
      OSVA_EXTERNAL_SECRET_ALLOWLIST: "MISSING",
      OSVA_EXTERNAL_SECRET_GRANTS: grants({
        purpose: "CONNECTOR",
        envName: "MISSING",
      }),
    });
    await expect(
      resolver.resolve(
        { key: "MISSING" },
        { workspaceId: WORKSPACE, purpose: "CONNECTOR" },
      ),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });
});
