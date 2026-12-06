# OSVA upgrade runbook (Community Edition)

Supported upgrade path for self-hosted Compose and Kubernetes deployments.

## Version lines

| From | To | SQL migrations |
|------|-----|----------------|
| Published git tag **`v1.0.0`** | **`1.1.0-rc.2`** (and 1.1.x) | Requires **`0023_execution_lease_slice`** (tag `v1.0.0` ends at **`0022_api_security_slice`**) |
| Already on **`1.1.0-rc.1`** or **`1.1.0-rc.2`** schema head | Later 1.1.x RC/GA | Apply any new append-only migrations after **`0023`** |
| Any **`0023`** database | M11 human auth head | Through **`0026_better_auth_user_image`** (`0024` identity, `0025` human auth, `0026` user image) |
| M12–M14 Community line (**`1.1.0-rc.4`** / **`1.1.0`**) | Same line (no new migrations in M15) | Head **`0030_approval_operation_binding_slice`** (`0027`–`0030`; see below) |
| Checkpoint & Resume V1 (this branch / upcoming release) | Schema carries **append-only** migrations after **`0030`** | Head **`0031_agent_checkpoint_resume_slice`** (`run_checkpoints`, `run_operation_journal`, `runs.recovery_metadata`, `INTERRUPTED` status); see below |
| **`1.1.0-rc.4`** published artifacts | **`1.1.0`** stable | **Drop-in** image/npm/PyPI version bump when all aligned packages move together; schema already at **`0030`** |
| Published platform **`1.1.1`** (schema **`0030`**) | **`1.2.0`** | Apply append-only migrations **`0031`–`0045`** (checkpoint/resume through inference budget); see § below |
| Schema at **`0045`** | Managed credentials / model lifecycle line | Through **`0049_model_connectivity_verification`** (`0046`–`0049`; see § below) |

See [`../release/COMPATIBILITY.md`](../release/COMPATIBILITY.md) and [`CHANGELOG.md`](../../CHANGELOG.md).

## Procedure

```text
backup PostgreSQL (and artifact store per your DR plan)
  → review CHANGELOG / release notes
  → pnpm db:migrations:status (or equivalent against production URL)
  → pull/build OCI image and/or Helm chart for target VERSION
  → run migrations (explicit job — never rely on app auto-migrate)
  → pnpm db:migrations:integrity (schema probe for 0023 lease objects)
  → roll web, worker, scheduler, workflow-orchestrator, knowledge-worker, mcp-server
  → verify /ready and authenticated /v1
  → reconcile legacy unleased RUNNING RunAttempts if upgrading to 1.1.x
```

## Database migrations

- Historical SQL under `packages/db/drizzle/` is **append-only**. Existing migration files are never rewritten.
- Migrations are **forward** operations. OSVA does not promise automatic database downgrade.
- Application rollback (previous image) and database rollback are **not equivalent**. Rolling back application binaries without matching schema expectations is unsupported.
- Take a PostgreSQL backup before upgrading production.
- After migrate, run `pnpm db:migrations:status` **and** `pnpm db:migrations:integrity`. A current journal row is not proof the 0023 lease columns and `run_attempts_expired_lease_idx` exist.
- If integrity reports `schema_mismatch`, do **not** blindly replay `0023_execution_lease_slice.sql`. Back up, compare catalog vs journal, then apply an explicit reviewed repair. See [`RUNBOOK.md`](RUNBOOK.md).

### Migration `0023_execution_lease_slice` (1.0.0 → 1.1.x)

Introduced after tag **`v1.0.0`**. Adds:

- `execution_owner` (nullable text)
- `execution_generation` (integer, default `0`)
- `lease_expires_at` (nullable timestamptz)
- Partial index `run_attempts_expired_lease_idx` on expired leased `RUNNING` rows

**Operator steps after 0023:**

1. Run migrate Job / `pnpm db:migrate` before rolling **workers** (workers host lease recovery).
2. Run `pnpm db:migrations:integrity` against the production database URL.
3. List legacy rows: `status = 'RUNNING' AND execution_owner IS NULL`.
4. Confirm no worker still owns each attempt; fail settled rows with an operator UPDATE or accept manual settlement. See [`EXECUTION_RECOVERY.md`](EXECUTION_RECOVERY.md).
5. Expect **`EXECUTION_INTERRUPTED`** on attempts whose lease expires while workers crash or stall. **Successor `RunAttempt` scheduling** (manual resume or automatic recovery) applies only to **opt-in checkpoint-enabled** Declarative runs after migration **`0031`** and when operation-journal safety allows — see [`EXECUTION_RECOVERY.md`](EXECUTION_RECOVERY.md). Legacy runs without checkpointing do **not** get automatic successor attempts from lease expiry alone.

### Migrations `0024`–`0026` (M11 human identity and authentication)

Append-only migrations after **`0023`**. They do not remove or rewrite API keys, Runs, or workflow data.

| Migration | Operator note |
| --- | --- |
| **`0024_identity_foundation_slice`** | Adds organizations, users, memberships, audit; nullable `workspaces.organization_id` |
| **`0025_human_authentication_slice`** | Better Auth session/account tables; `PENDING_SETUP` user status |
| **`0026_better_auth_user_image`** | Nullable `users.image` |

**After migrate to head:**

1. Set **`OSVA_AUTH_SECRET`** (≥ 32 characters) on **`apps/web`** before enabling human login.
2. Set **`OSVA_AUTH_BASE_URL`** to the public web URL and **`OSVA_AUTH_TRUSTED_ORIGINS`** to include Console browser origins (see [`.env.example`](../../.env.example)).
3. Run **`pnpm identity:bootstrap`** once per environment (or `OSVA_PROCESS=identity-bootstrap` in the OCI image). Save the one-time setup token from stdout.
4. Complete setup via **`POST /v1/auth/setup/complete`** or Console **`/setup`**.
5. Start Console in default human-session mode (**no** `OSVA_CONSOLE_API_KEY`). Optional legacy BFF: `OSVA_CONSOLE_LEGACY_API_KEY_MODE=true`.

Existing workspace API keys remain valid for CLI, SDK, and MCP. See [`M11_CLOSEOUT_SUMMARY.md`](M11_CLOSEOUT_SUMMARY.md).

### Migrations `0027`–`0028` (M12 model connections and M13 playground)

Append-only migrations after **`0026`**. They do not remove Runs, workflow data, or API keys.

| Migration | Operator note |
| --- | --- |
| **`0027_model_provider_connections`** | Model provider connection registry tables for self-hosted and external model endpoints (M12.1) |
| **`0028_playground_memory_restriction`** | Playground/evaluation memory restriction metadata (M13.7) |

### Migration `0029_evaluation_quality_gate_slice` (M13.7.5)

Introduced for batch evaluation **quality gate** persistence. Adds:

- Nullable `evaluation_runs.quality_gate_policy` (jsonb)
- Table `evaluation_run_gate_assessments` (one row per terminal evaluation run assessment)

**Operator steps after `0029`:**

1. Run migrate before rolling **web** and **worker** (evaluation runs and assessments are written through control-plane APIs and child Runs).
2. Run `pnpm db:migrations:status` and `pnpm db:migrations:integrity` — journal head should include **`0029_evaluation_quality_gate_slice`**.
3. Existing evaluation runs without a gate policy behave as before; assessments appear only when a suite launch supplied `qualityGatePolicy` and the run reached a terminal coordinator state.

See [`M13_7_5_CLOSEOUT_SUMMARY.md`](M13_7_5_CLOSEOUT_SUMMARY.md).

### Migration `0030_approval_operation_binding_slice` (M14.5)

Introduced for **operation-bound workflow approvals**. Adds nullable columns on `approval_requests`:

- `operation_kind` (text)
- `operation_digest` (text)
- `expires_at` (timestamptz)

**Operator steps after `0030`:**

1. Run migrate before rolling **web**, **worker**, and **workflow-orchestrator** (approval creation and resume verify bindings in domain + orchestration).
2. Run `pnpm db:migrations:integrity` — journal head should include **`0030_approval_operation_binding_slice`**.
3. **Legacy rows:** Approval requests created before **`0030`** may have null binding columns; decide/resume paths skip digest verification for those rows (see [`M14_5_ACCEPTANCE_SUMMARY.md`](M14_5_ACCEPTANCE_SUMMARY.md)).
4. **Forward-only:** Do not downgrade application binaries to builds that predate M14.5 after **`0030`** is applied unless you accept unsupported schema/application skew.

Published **`1.1.0`** artifacts ship through **`0030_approval_operation_binding_slice`**. Checkpoint & Resume adds **`0031`** in a later line (see next section). Verify with `pnpm db:migrations:verify`.

### Migration `0031_agent_checkpoint_resume_slice` (Checkpoint & Resume V1)

Introduced for **opt-in** Declarative **checkpoint resume**. Adds:

- Run status **`INTERRUPTED`** (constraint widen on `runs.status`)
- Nullable `runs.recovery_metadata` (jsonb)
- Tables **`run_checkpoints`** and **`run_operation_journal`** (durable checkpoint blobs and per-run tool operation journal)
- Partial index **`runs_interrupted_recovery_idx`** for recovery scans

**Operator steps after `0031`:**

1. Run migrate before rolling **web** and **worker** (APIs expose recovery/read and resume; workers persist checkpoints and host recovery scheduling).
2. Run `pnpm db:migrations:integrity` — journal head should include **`0031_agent_checkpoint_resume_slice`**; `schema integrity` should report **`applied_and_matches`**.
3. **Forward-only:** Downgrading to a build that predates **`0031`** after this migration is applied is unsupported (checkpoint rows reference `run_attempts`).

### Migrations `0046`–`0049` (managed credentials, security closure, model lifecycle, connectivity verification)

Append-only migrations after **`0045`**. They extend model provider operations; they do not remove Runs, workflow data, or API keys.

| Migration | Operator note |
| --- | --- |
| **`0046_managed_credentials`** | Workspace-scoped **`managed_credentials`** and immutable **`managed_credential_versions`** (AES-256-GCM ciphertext in PostgreSQL). Requires **`OSVA_CREDENTIAL_MASTER_KEY_FILE`** or **`OSVA_CREDENTIAL_MASTER_KEY`** on **web** and **worker** (same bytes, same **`OSVA_CREDENTIAL_KEY_ID`**) before create/rotate/resolve. Unset key: processes start; managed APIs fail closed. See [`../deployment/CONFIGURATION.md`](../deployment/CONFIGURATION.md) and [ADR-014](../adr/ADR-014-managed-credential-encryption.md). |
| **`0047_credential_security_closure`** | Per-version **`status`** / **`revoked_at`**, and **`approved_custom_endpoint`** on credential versions. Custom base URLs need connection-version **`authorizeCredentialUse`** plus a credential version that names the approved destination. Version revoke via **`POST /v1/managed-credentials/:id/versions/:versionId/revoke`** (audited; plaintext never logged). External env secrets: default-deny without **`OSVA_EXTERNAL_SECRET_GRANTS`**; optional **`OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED=true`** only during migration ([`SECRET_RESOLVER_CONTRACT.md`](../contracts/SECRET_RESOLVER_CONTRACT.md)). |
| **`0048_model_resource_lifecycle`** | **`ACTIVE` / `ARCHIVED`** on **`model_profiles`** and **`model_provider_connections`**. Archive hides resources from new configuration; restore does not bypass credential or authorization checks. Permanent delete remains dependency-gated and does not revoke managed credentials ([`MODEL_PROVIDER_CAPABILITY_MATRIX.md`](../architecture/MODEL_PROVIDER_CAPABILITY_MATRIX.md)). |
| **`0049_model_connectivity_verification`** | Durable verification rows for connection versions and model profile versions (**`TESTING` / `READY` / `FAILED`**). Console **Test connection** / model test persist outcome for later UI and APIs; verification is binding-scoped (connection version, credential version, model). |

**Operator steps after `0046`–`0049`:**

1. **Backup PostgreSQL** and the **credential master key** outside the database ([`BACKUP_AND_RECOVERY.md`](BACKUP_AND_RECOVERY.md)). Losing or replacing the key without the original bytes makes existing ciphertext unrecoverable; rotating **`OSVA_CREDENTIAL_KEY_ID`** to new bytes without a deliberate re-encryption plan has the same effect.
2. Run migrate before rolling **web** and **worker** (managed credential APIs and connectivity tests run on the control plane; resolution runs on worker model paths).
3. Run `pnpm db:migrations:status` and `pnpm db:migrations:integrity` — journal head should include **`0049_model_connectivity_verification`**.
4. **Provision master key** on Compose (`deploy/compose/.env` **`OSVA_CREDENTIAL_MASTER_KEY`** or mount a file and set **`OSVA_CREDENTIAL_MASTER_KEY_FILE`** in both services) or Helm (`existingSecret` / `secretEnv`; never commit values). Web and worker must agree.
5. **Migrate environment-backed provider keys:** add explicit **`OSVA_EXTERNAL_SECRET_GRANTS`** per workspace (and tighten **`OSVA_EXTERNAL_SECRET_ALLOWLIST`** if needed), or move keys into Console managed credentials. Turn off **`OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED`** once grants are in place.
6. **Custom endpoints:** publish a new connection version with **`authorizeCredentialUse`**; rotate managed credentials to bind **`approved_custom_endpoint`** if not already set.
7. **Forward-only:** Downgrading to a build that predates **`0046`** after these migrations are applied is unsupported.

## Runtime behavior changes (1.1.x)

- Execution leases and fencing on RunAttempt; heartbeats renew leases in PostgreSQL time.
- BullMQ remains transport; queue redelivery reuses the same RunAttemptId.
- With **`0031`** and checkpoint-enabled agents: lease expiry may move a Run to **`INTERRUPTED`** and allow **`POST /v1/runs/:runId/resume`** or automatic successor attempts when safe ([`EXECUTION_RECOVERY.md`](EXECUTION_RECOVERY.md)).
- HTTP abuse rate limits: **`429 RATE_LIMITED`**; Valkey outage on protected paths → **`503 SERVICE_UNAVAILABLE`** (fail-closed).
- Optional RunAttempt **`execution`** diagnostics on GET attempt resources (additive JSON).

## Helm

1. Update chart `version` / `appVersion` and image tag to the target release (for example **`1.1.0`** from root `VERSION`; for RC pins see [`../release/RC4_VERIFICATION.md`](../release/RC4_VERIFICATION.md)).
2. Run `helm upgrade` — the chart migration Job hook runs before workloads when enabled.
3. Run bootstrap only for **new** environments (not on every upgrade).
4. Roll Deployments if hook jobs do not restart apps automatically.

## Compose

1. Pull the new image tag (`OSVA_IMAGE`, for example `ghcr.io/osva-ai/osva:1.1.0` after stable publication, or `:1.1.0-rc.4` for RC).
2. `docker compose run --rm migrate`
3. `docker compose up -d` to recreate app services.

### CLI-managed installations (`osva platform upgrade`)

For installations created with `osva setup`, prefer explicit lifecycle commands over ad-hoc Compose:

```bash
osva platform upgrade --to 1.1.1 --dry-run
# After PostgreSQL + artifact backups (manual — see BACKUP_AND_RECOVERY.md):
osva platform upgrade --to 1.1.1 --backup-confirmed --yes
```

**From platform `1.1.0` → `1.1.1` (M16):** no new SQL migrations; the CLI replaces the compose template to add Console and installation-status services. Requires npm **`@osva-ai/cli@1.1.2`** (or newer 1.1.x distribution) with bundled catalog paths.

**From platform `1.1.1` → `1.2.0`:** SQL migrations required through **`0045_inference_budget_recovery`** (and through **`0049`** on builds that ship managed credentials — verify head with `pnpm db:migrations:status`). Requires npm **`@osva-ai/cli@1.2.0`** (or newer **`1.2.x`** distribution) with bundled upgrade catalog. Run migrate before rolling **web**, **worker**, and **workflow-orchestrator**. Take a PostgreSQL backup; use **`--backup-confirmed`** on upgrade. When managed credentials are in use, back up **`OSVA_CREDENTIAL_MASTER_KEY_*`** separately from PostgreSQL.

```bash
osva platform upgrade --to 1.2.0 --dry-run
osva platform upgrade --to 1.2.0 --backup-confirmed --yes
```

Operators on **`1.1.0`** must upgrade to **`1.1.1`** before **`1.2.0`** (no direct catalog path).

- `--dry-run` is read-only and prints the planned image change, migration expectation, backup requirements, and blocking issues.
- `--backup-confirmed` is operator attestation only; OSVA does not verify backups or restore them.
- `--yes` confirms execution; it does **not** bypass backup attestation.
- Upgrades refuse downgrades and unknown version paths (see bundled `upgrade-catalog.json` in the CLI).
- Interrupted upgrades persist non-secret state under `.osva/upgrade-state.json` for diagnosis. Application rollback and database rollback are not equivalent; see recovery notes in this runbook.

Day-to-day start/stop/restart remains `osva platform start|stop|restart` (no implicit pull or migrate).

## Verification

- `GET /ready` returns `200` on web (may name `postgres` and/or `valkey` on failure without leaking secrets).
- Worker logs show queue consumption and recovery ticker activity.
- Authenticated `/v1` request succeeds with a valid API key (machine plane unchanged).
- Optional: human login via Console or `POST /v1/auth/login` after bootstrap and setup.
- Optional: `pnpm release:acceptance` on a disposable environment (kind optional via `OSVA_KIND_ACCEPTANCE=true`).

## Rollback limitations

- Forward-only schema: downgrading to **`v1.0.0`** application images after **`0023`** applied is **unsupported**.
- Artifact bytes and PostgreSQL are not atomically backed up by OSVA; plan cross-store recovery explicitly ([`BACKUP_AND_RECOVERY.md`](BACKUP_AND_RECOVERY.md)).
