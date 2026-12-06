# ADR-014: Managed credential storage for Community Edition

**Status:** Accepted for CRED.1–2. CRED.2 closes workspace grants, destination binding, and version revocation.

**Date:** 2026-12-04

## Context

Provider credentials are stored as environment-variable names on immutable connection versions. `ProcessEnvSecretResolver` reads those names from the shared process environment. A workspace member who can append a connection version can name an infrastructure variable or send a deployment API key to a caller-supplied base URL.

Community Edition must let a workspace store a provider API key without a mandatory external vault and without putting that key in an env file.

## Decision

Store managed credentials in PostgreSQL. Encrypt each immutable credential version with AES-256-GCM from Node.js `crypto` (12-byte random nonce, 16-byte tag, format version 1). Additional authenticated data binds format version, key id, workspace id, credential id, credential version id, purpose, and provider.

The master key is 32 bytes, supplied by `OSVA_CREDENTIAL_MASTER_KEY_FILE` or `OSVA_CREDENTIAL_MASTER_KEY`, never both. It is not written next to ciphertext and is not printed at startup. Unset configuration leaves existing deployments running. Managed create, rotate, and resolve then fail closed. There is no plaintext fallback.

`key_id` is stored with every version. This slice loads one key. A later key ring can select by that id. Replacing the key bytes under the same id makes existing ciphertext fail authentication. Provider-key rotation creates a new credential version and does not retarget published connection versions.

OpenBao, Vault, Infisical, and cloud KMS remain future `SecretResolver` adapters. They are not required for Community Edition.

## Consequences

- Web and worker processes that hold the master key can decrypt. That is the Community Edition boundary.
- Losing the master key makes ciphertext unrecoverable. Operators back up the key outside PostgreSQL.
- Custom provider endpoints do not receive a credential unless the connection version sets `authorizeCredentialUse`. A managed credential version also stores one normalized approved destination. A different destination is rejected. Outbound private-network, DNS, redirect, and TLS checks stay in force.
- Environment references resolve only through an operator allowlist and an explicit grant for the workspace, purpose, and provider. Infrastructure variable names cannot be allowlisted. Provider key names are not forwarded into connector or remote-runtime authentication. `OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED=true` is the documented migration opt-in and is off by default.
- Credential versions are `ACTIVE` or `REVOKED`. Revoking one version does not revoke its replacement and does not retarget published bindings. Credential disable and revoke still cover every version. Gemini requests send `x-goog-api-key` and do not put the key on the URL.
