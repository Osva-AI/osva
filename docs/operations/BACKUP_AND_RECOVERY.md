# Backup and recovery (OSS 1.0)

## PostgreSQL (required)

PostgreSQL stores OSVA product state: Runs, Workflows, Agents, schedules, knowledge metadata, API keys, and migration history.

- Take regular logical or volume backups using your standard PostgreSQL tooling (`pg_dump`, managed service snapshots, etc.).
- Recovery requires restoring PostgreSQL **before** pointing a new OSVA version at the cluster unless you intentionally start fresh.
- Test restores periodically.

## Artifact storage

When artifact retention matters, back up the artifact store:

- **Filesystem mode (Compose):** back up the shared artifact volume path (`OSVA_ARTIFACT_FILESYSTEM_ROOT`).
- **S3-compatible mode (recommended production):** use bucket versioning/replication per your object-store practices.

## Valkey

Valkey is **not** the durable semantic authority, but it is **not** casually disposable:

- Queued and in-flight BullMQ messages may be lost if Valkey data is wiped without draining workers.
- After Valkey loss, restart workers and inspect Runs/WorkflowRuns for stuck attempts; replay policies depend on workflow/run state.

Prefer Valkey persistence (AOF/RDB) or managed Redis/Valkey backups when you require stronger transport durability.

## Secrets

OSVA expects secrets via environment variables or Kubernetes Secrets (`OSVA_DATABASE_URL`, provider API keys, S3 credentials, etc.).

- OSVA does not back up external secret stores.
- Document secret rotation separately from application upgrades.

### Managed credential master key (after migration `0046`)

Workspace provider keys stored as **managed credentials** are encrypted in PostgreSQL. The **32-byte AES-256 master key** lives only in operator configuration (`OSVA_CREDENTIAL_MASTER_KEY_FILE` or `OSVA_CREDENTIAL_MASTER_KEY`, plus `OSVA_CREDENTIAL_KEY_ID`), not in the database.

- **Back up the key file or secret value** with the same discipline as database backups. Store it outside the PostgreSQL volume.
- **Recovery:** Restore PostgreSQL **and** the **same** key bytes that encrypted existing `managed_credential_versions` rows. A backup of the database alone is insufficient to decrypt credentials after key loss.
- **Consequences of loss or replacement:** Existing ciphertext becomes unreadable; managed create/rotate/resolve fail until a new key is provisioned and operators re-enter provider keys. Do not reuse a `OSVA_CREDENTIAL_KEY_ID` label with different key material.
- **Compose / Helm:** Web and worker must receive **identical** key configuration. See [`../deployment/CONFIGURATION.md`](../deployment/CONFIGURATION.md).

External (environment) provider secrets remain operator-managed; scoped grants are documented in [`../contracts/SECRET_RESOLVER_CONTRACT.md`](../contracts/SECRET_RESOLVER_CONTRACT.md).
