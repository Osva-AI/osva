import { CREDENTIAL_ENCRYPTION_FORMAT_VERSION } from "@osva-ai/contracts";

export interface CredentialEncryptionContext {
  readonly workspaceId: string;
  readonly credentialId: string;
  readonly credentialVersionId: string;
  readonly purpose: string;
  readonly provider: string;
  readonly keyId: string;
}

/**
 * Length-prefixed additional authenticated data.
 * Binds ciphertext to workspace, credential version, purpose, provider, and key id.
 */
export function credentialEncryptionAad(
  context: CredentialEncryptionContext,
): Buffer {
  const parts = [
    String(CREDENTIAL_ENCRYPTION_FORMAT_VERSION),
    context.keyId,
    context.workspaceId,
    context.credentialId,
    context.credentialVersionId,
    context.purpose,
    context.provider,
  ];
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const value = Buffer.from(part, "utf8");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(value.length);
    chunks.push(length, value);
  }
  return Buffer.concat(chunks);
}
