import { readFileSync } from "node:fs";

import type { CredentialMasterKeyMaterial } from "./aes-gcm-credential-encryptor.js";

export const CREDENTIAL_MASTER_KEY_ENV = "OSVA_CREDENTIAL_MASTER_KEY";
export const CREDENTIAL_MASTER_KEY_FILE_ENV = "OSVA_CREDENTIAL_MASTER_KEY_FILE";
export const CREDENTIAL_KEY_ID_ENV = "OSVA_CREDENTIAL_KEY_ID";
export const DEFAULT_CREDENTIAL_KEY_ID = "local-1";

/**
 * Loads the managed-credential master key from a file or environment variable.
 * Returns undefined when neither is configured. Never logs key material.
 * A malformed key fails closed instead of falling back to plaintext.
 */
export function loadCredentialMasterKey(
  env: NodeJS.ProcessEnv = process.env,
): CredentialMasterKeyMaterial | undefined {
  const filePath = env[CREDENTIAL_MASTER_KEY_FILE_ENV]?.trim() ?? "";
  const inline = env[CREDENTIAL_MASTER_KEY_ENV]?.trim() ?? "";
  if (filePath.length > 0 && inline.length > 0) {
    throw new Error(
      "Set only one of OSVA_CREDENTIAL_MASTER_KEY_FILE or OSVA_CREDENTIAL_MASTER_KEY.",
    );
  }
  if (filePath.length === 0 && inline.length === 0) {
    return undefined;
  }

  const encoded =
    filePath.length > 0 ? readFileSync(filePath, "utf8").trim() : inline;
  const key = decodeMasterKey(encoded);
  if (key.length !== 32) {
    throw new Error(
      "The managed credential master key must decode to 32 bytes.",
    );
  }

  return {
    keyId: readKeyId(env),
    key,
  };
}

function readKeyId(env: NodeJS.ProcessEnv): string {
  const raw = env[CREDENTIAL_KEY_ID_ENV]?.trim() ?? "";
  const keyId = raw.length === 0 ? DEFAULT_CREDENTIAL_KEY_ID : raw;
  if (keyId.length > 64 || !/^[A-Za-z0-9._-]+$/.test(keyId)) {
    throw new Error("OSVA_CREDENTIAL_KEY_ID is invalid.");
  }
  return keyId;
}

function decodeMasterKey(encoded: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error(
      "The managed credential master key must be standard base64.",
    );
  }
  return Buffer.from(encoded, "base64");
}
