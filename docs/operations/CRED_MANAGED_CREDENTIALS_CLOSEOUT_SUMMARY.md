# CRED — Managed credentials and Console Models closeout

Branch: **`feat/managed-credentials`** (against `origin/main`).

Cross-reference: [ADR-014](../adr/ADR-014-managed-credential-encryption.md) · [`REST_API_V1.md`](../contracts/REST_API_V1.md) § Managed credentials · [`UPGRADE.md`](UPGRADE.md) § Migrations `0046`–`0049` · [`IMPLEMENTATION_TRACKER.md`](../roadmap/IMPLEMENTATION_TRACKER.md) § CRED

---

## 1. Closure status

| Declaration | Value |
| --- | --- |
| **CRED implementation on branch** | **YES** — credentials, security closure, model lifecycle, connectivity persistence, Console Models flows |
| **CRED verification-complete (unconditional)** | **NO** — hosted CI and full integration-profile obligations remain operator-managed |
| **Full milestone qualification** | **NOT CLAIMED** — this document records slice delivery and scoped evidence only |

---

## 2. Delivered capabilities (consolidated)

1. **Managed credentials (CRED.1–2)** — Workspace-scoped provider API keys encrypted in PostgreSQL; create, rotate, disable/enable/revoke, per-version revoke; master key via `OSVA_CREDENTIAL_MASTER_KEY_*`.
2. **External secret hardening** — Default-deny env resolution without `OSVA_EXTERNAL_SECRET_GRANTS`; infrastructure env names blocked; optional `OSVA_EXTERNAL_SECRET_LEGACY_UNSCOPED` for migration.
3. **Custom endpoint binding** — Connection `authorizeCredentialUse` plus credential-version `approvedCustomEndpoint`; outbound network policy unchanged in role.
4. **Model resource lifecycle (CRED.3)** — Archive/restore on profiles and provider connections; permanent delete gated on dependency scans.
5. **Discovery and connectivity (CRED.4)** — Provider model catalog listing; connectivity probes; persisted verification rows per immutable profile/connection version (`0049`).
6. **Console Models** — Setup/update wizards, BFF proxies, operator-facing provider failure mapping; UI accepted by operator for this slice (non-critical polish deferred).

**Migrations:** `0046_managed_credentials`, `0047_credential_security_closure`, `0048_model_resource_lifecycle`, `0049_model_connectivity_verification`.

---

## 3. Upgrade and operations

- Run SQL migrations through **`0049`** before rolling **web**, **worker**, and **workflow-orchestrator**.
- Provision the **same** 32-byte master key and `OSVA_CREDENTIAL_KEY_ID` on web and worker ([`CONFIGURATION.md`](../deployment/CONFIGURATION.md)).
- Back up PostgreSQL and the master key **separately** ([`BACKUP_AND_RECOVERY.md`](BACKUP_AND_RECOVERY.md)).
- Migrate env-backed provider keys using explicit grants or Console managed credentials; disable legacy unscoped env after migration.

---

## 4. Verified capabilities (scoped)

| Area | Evidence | Notes |
| --- | --- | --- |
| Crypto and domain isolation | `adapters/credential-crypto` unit tests; `managed-credential-security.test.ts`; `managed-credentials.integration.test.ts` | Hermetic / DB integration |
| HTTP contracts | `managed-credential-http.test.ts`; v1 route inventory | Metadata-only responses |
| Anthropic connectivity probe | `anthropic-connectivity-probe.test.ts` | Fake provider server |
| OpenAI discovery | Operator demonstration | Live catalog after key refresh |
| Anthropic connectivity | Operator demonstration | Live probe — **not** a full provider certification matrix |
| Console production build | Operator confirmation | Regression resolved in slice |

**Not verified in this slice:** **Gemini live** catalog/connectivity (adapter and harness tests only). Custom gateway operator matrices beyond documented unsupported-catalog behavior.

---

## 5. Deferred limitations

| Limitation | Detail |
| --- | --- |
| Duplicate inference on model update | Saving a model profile after a passing draft test may run connectivity again (`model-profile-update-dialog`). |
| Richer connectivity errors in UI | Operator failures are sanitized via `model-provider-operator-failure`; raw provider bodies are not shown immediately. |
| Console BFF | Version revoke not proxied; use web `/v1/managed-credentials/.../revoke` directly. |
| UI polish | Local `osva-design-reference/` assets (gitignored) — not product deliverables. |

---

## 6. Closeout verification (final pre-commit corrections)

| Check | Result | When |
| --- | --- | --- |
| Prettier (changed `.ts` / `.md` in this pass) | **PASS** | Final pre-commit corrections |
| `@osva/adapters-model-provider-connectivity` lint | **PASS** | Final pre-commit corrections |
| `anthropic-connectivity-probe.test.ts` (2 tests) | **PASS** | Final pre-commit corrections |
| `node scripts/release/docs-link-check.mjs` | **PASS** (233 markdown files) | Final pre-commit corrections |
| `git diff --check` | **PASS** | Final pre-commit corrections |
| `pnpm verify:branch` / `verify:ci:clean` | **NOT RUN** | Human pre-push / PR CI |
| Git commit / push / PR | **NOT PERFORMED** | Awaiting explicit authorization |

Do **not** retroactively mark hosted CI or full integration profile **PASS** without recorded runs on the committed branch.