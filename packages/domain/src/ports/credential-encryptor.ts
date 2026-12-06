export interface CredentialCiphertext {
  readonly formatVersion: 1;
  readonly keyId: string;
  readonly ciphertext: Buffer;
  readonly nonce: Buffer;
  readonly authTag: Buffer;
}

export interface CredentialEncryptInput {
  readonly workspaceId: string;
  readonly credentialId: string;
  readonly credentialVersionId: string;
  readonly purpose: string;
  readonly provider: string;
  readonly plaintext: string;
}

export interface CredentialDecryptInput extends CredentialCiphertext {
  readonly workspaceId: string;
  readonly credentialId: string;
  readonly credentialVersionId: string;
  readonly purpose: string;
  readonly provider: string;
}

/**
 * Application-level authenticated encryption for managed credential payloads.
 * Implementations must not log plaintext, ciphertext, or key bytes.
 */
export interface CredentialEncryptor {
  readonly formatVersion: 1;
  readonly keyId: string;
  encrypt(input: CredentialEncryptInput): CredentialCiphertext;
  decrypt(input: CredentialDecryptInput): string;
  /** SHA-256 of the supplied bytes. Callers must not log `material`. */
  fingerprint(material: Uint8Array): Buffer;
}
