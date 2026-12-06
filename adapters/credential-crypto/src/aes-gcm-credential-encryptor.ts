import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import { CREDENTIAL_ENCRYPTION_FORMAT_VERSION } from "@osva-ai/contracts";
import {
  CredentialDecryptionError,
  CredentialEncryptionUnavailableError,
  type CredentialDecryptInput,
  type CredentialEncryptInput,
  type CredentialEncryptor,
  type CredentialCiphertext,
} from "@osva/domain";

import { credentialEncryptionAad } from "./credential-encryption-aad.js";

export interface CredentialMasterKeyMaterial {
  readonly keyId: string;
  readonly key: Buffer;
}

export class AesGcmCredentialEncryptor implements CredentialEncryptor {
  readonly formatVersion = CREDENTIAL_ENCRYPTION_FORMAT_VERSION;
  readonly keyId: string;
  private readonly key: Buffer;

  constructor(master: CredentialMasterKeyMaterial) {
    if (master.key.length !== 32) {
      throw new CredentialEncryptionUnavailableError();
    }
    this.keyId = master.keyId;
    this.key = Buffer.from(master.key);
  }

  encrypt(input: CredentialEncryptInput): CredentialCiphertext {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(credentialEncryptionAad(this.context(input)));
    const ciphertext = Buffer.concat([
      cipher.update(input.plaintext, "utf8"),
      cipher.final(),
    ]);
    return {
      formatVersion: this.formatVersion,
      keyId: this.keyId,
      ciphertext,
      nonce,
      authTag: cipher.getAuthTag(),
    };
  }

  decrypt(input: CredentialDecryptInput): string {
    if (
      input.keyId !== this.keyId ||
      input.formatVersion !== this.formatVersion
    ) {
      throw new CredentialEncryptionUnavailableError();
    }
    if (input.nonce.length !== 12 || input.authTag.length !== 16) {
      throw new CredentialDecryptionError();
    }

    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, input.nonce);
      decipher.setAAD(
        credentialEncryptionAad({
          workspaceId: input.workspaceId,
          credentialId: input.credentialId,
          credentialVersionId: input.credentialVersionId,
          purpose: input.purpose,
          provider: input.provider,
          keyId: input.keyId,
        }),
      );
      decipher.setAuthTag(input.authTag);
      const plaintext = Buffer.concat([
        decipher.update(input.ciphertext),
        decipher.final(),
      ]);
      return plaintext.toString("utf8");
    } catch (error) {
      if (
        error instanceof CredentialDecryptionError ||
        error instanceof CredentialEncryptionUnavailableError
      ) {
        throw error;
      }
      throw new CredentialDecryptionError();
    }
  }

  fingerprint(material: Uint8Array): Buffer {
    return createHash("sha256").update(material).digest();
  }

  private context(input: CredentialEncryptInput): {
    readonly workspaceId: string;
    readonly credentialId: string;
    readonly credentialVersionId: string;
    readonly purpose: string;
    readonly provider: string;
    readonly keyId: string;
  } {
    return {
      workspaceId: input.workspaceId,
      credentialId: input.credentialId,
      credentialVersionId: input.credentialVersionId,
      purpose: input.purpose,
      provider: input.provider,
      keyId: this.keyId,
    };
  }
}
