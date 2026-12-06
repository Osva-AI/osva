# SecretResolver Contract

## Purpose

Resolve secret values without storing them in normal OSVA records.

## Interface

```text
resolve(secretReference, context?) -> secret value
```

`context` carries `workspaceId`, `purpose` (`MODEL_PROVIDER`, `CONNECTOR`, or `RUNTIME`), and an optional provider. `ProcessEnvSecretResolver` denies the call when context is missing.

## Rules

- secret values never returned to browser APIs;
- secret values never logged;
- domain stores references only;
- `.env` is one possible implementation, not the domain model.

## Reference sources

`SecretReference.source` distinguishes two stores:

- `environment` (or omitted): an operator-allowlisted process variable. `OSVA_EXTERNAL_SECRET_ALLOWLIST` unset keeps the compatibility set `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and `GOOGLE_GEMINI_API_KEY`. An empty value allowlists nothing. Infrastructure names such as `OSVA_DATABASE_URL`, `OSVA_AUTH_SECRET`, and `OSVA_CREDENTIAL_MASTER_KEY` are never resolvable. Resolution also requires `OSVA_EXTERNAL_SECRET_GRANTS` to match the workspace, purpose, and provider. Provider key names are rejected for `CONNECTOR` and `RUNTIME` even when granted. `OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED=true` is an explicit migration opt-in for unscoped `MODEL_PROVIDER` resolution and is not the default. The allowlist, denylist, and grant helpers are exported from `@osva-ai/contracts/external-secret-policy` for server processes and are not re-exported from the contracts root, so Console client bundles do not embed those names.
- `managed`: an immutable workspace credential version. The key is the marker `managed`. Plaintext is resolved only inside provider execution and connectivity tests.

Managed ciphertext lives in PostgreSQL (ADR-014). There is no public decrypt API.

## Future adapters

May include Vault-compatible or cloud secret systems. They must not replace the allowlist or the endpoint-binding checks.
