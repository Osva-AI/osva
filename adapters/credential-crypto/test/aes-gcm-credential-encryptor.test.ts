import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  CredentialDecryptionError,
  CredentialEncryptionUnavailableError,
} from "@osva/domain";

import { AesGcmCredentialEncryptor } from "../src/aes-gcm-credential-encryptor.js";
import { loadCredentialMasterKey } from "../src/load-credential-master-key.js";

const SECRET = "sk-test-managed-credential";

function encryptor(key = randomBytes(32), keyId = "local-1") {
  return new AesGcmCredentialEncryptor({ keyId, key });
}

const context = {
  workspaceId: "ws-a",
  credentialId: "mcred-a",
  credentialVersionId: "mcredv-a",
  purpose: "PROVIDER_API_KEY",
  provider: "OPENAI",
};

describe("AesGcmCredentialEncryptor", () => {
  it("round-trips a secret and uses a fresh nonce for the same plaintext", () => {
    const cipher = encryptor();
    const first = cipher.encrypt({ ...context, plaintext: SECRET });
    const second = cipher.encrypt({ ...context, plaintext: SECRET });
    expect(first.ciphertext.equals(second.ciphertext)).toBe(false);
    expect(first.nonce.equals(second.nonce)).toBe(false);
    expect(cipher.decrypt({ ...first, ...context })).toBe(SECRET);
    expect(cipher.decrypt({ ...second, ...context })).toBe(SECRET);
    expect(first.ciphertext.toString("utf8")).not.toContain(SECRET);
  });

  it("rejects ciphertext, tag, and key tampering", () => {
    const cipher = encryptor();
    const sealed = cipher.encrypt({ ...context, plaintext: SECRET });
    const tamperedCiphertext = Buffer.from(sealed.ciphertext);
    tamperedCiphertext[0] = tamperedCiphertext[0]! ^ 0xff;
    expect(() =>
      cipher.decrypt({ ...sealed, ...context, ciphertext: tamperedCiphertext }),
    ).toThrow(CredentialDecryptionError);

    const tamperedTag = Buffer.from(sealed.authTag);
    tamperedTag[0] = tamperedTag[0]! ^ 0xff;
    expect(() =>
      cipher.decrypt({ ...sealed, ...context, authTag: tamperedTag }),
    ).toThrow(CredentialDecryptionError);

    const other = encryptor(randomBytes(32), sealed.keyId);
    expect(() => other.decrypt({ ...sealed, ...context })).toThrow(
      CredentialDecryptionError,
    );
  });

  it("rejects credential and workspace context substitution", () => {
    const cipher = encryptor();
    const sealed = cipher.encrypt({ ...context, plaintext: SECRET });
    expect(() =>
      cipher.decrypt({ ...sealed, ...context, workspaceId: "ws-b" }),
    ).toThrow(CredentialDecryptionError);
    expect(() =>
      cipher.decrypt({ ...sealed, ...context, credentialId: "mcred-b" }),
    ).toThrow(CredentialDecryptionError);
    expect(() =>
      cipher.decrypt({
        ...sealed,
        ...context,
        credentialVersionId: "mcredv-b",
      }),
    ).toThrow(CredentialDecryptionError);
  });

  it("does not decrypt under a different key id", () => {
    const cipher = encryptor();
    const sealed = cipher.encrypt({ ...context, plaintext: SECRET });
    expect(() =>
      cipher.decrypt({ ...sealed, ...context, keyId: "other-key" }),
    ).toThrow(CredentialEncryptionUnavailableError);
  });

  it("fails closed when the master key is missing or malformed", () => {
    expect(loadCredentialMasterKey({})).toBeUndefined();
    expect(() =>
      loadCredentialMasterKey({
        OSVA_CREDENTIAL_MASTER_KEY: Buffer.from("short").toString("base64"),
      }),
    ).toThrow(/32 bytes/);
    expect(() =>
      loadCredentialMasterKey({
        OSVA_CREDENTIAL_MASTER_KEY: randomBytes(32).toString("base64"),
        OSVA_CREDENTIAL_MASTER_KEY_FILE: "also-set",
      }),
    ).toThrow(/only one/);
    const loaded = loadCredentialMasterKey({
      OSVA_CREDENTIAL_MASTER_KEY: randomBytes(32).toString("base64"),
    });
    expect(loaded?.keyId).toBe("local-1");
    expect(loaded?.key.length).toBe(32);
  });
});
