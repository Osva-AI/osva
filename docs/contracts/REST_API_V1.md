# REST API V1 (Stage 3.7 freeze)

`/v1` is the public major REST version for OSVA Community 1.0.

## Authentication

Two **Community Edition** planes (M11):

| Plane | Routes | Credential |
| --- | --- | --- |
| **Machine** | Product `/v1/*` (except human auth routes) | `Authorization: Bearer <osva_ak_…>` |
| **Human** | `/v1/auth/*` and human-authorized product routes | HttpOnly session cookie (`osva.session_token`); mutating auth routes require trusted browser `Origin` |

- Public probes: `GET /health`, `GET /ready` only.
- Machine workspace identity is derived from the API-key `RequestPrincipal`.
- Human workspace context uses membership plus `x-osva-workspace-id` where required (must match path workspace id).
- Client-supplied workspace IDs in bodies or query strings are not authoritative for either plane.
- Invalid Bearer credentials do **not** fall back to a session cookie.

## Authorization and tenancy

| Condition | HTTP | Code |
| --- | --- | --- |
| Missing/invalid API key on `/v1` | 401 | `AUTHENTICATION_REQUIRED` |
| Missing resource or foreign workspace ID | 404 | `RESOURCE_NOT_FOUND` |
| Resource in workspace, role lacks action | 403 | `PERMISSION_DENIED` |
| JSON body above default limit | 413 | `REQUEST_TOO_LARGE` |
| Abuse rate limit exceeded | 429 | `RATE_LIMITED` |
| Rate-limit store unavailable | 503 | `SERVICE_UNAVAILABLE` |

Foreign workspace access must not return `403` (existence leak).

## Error envelope

Stable security and tenancy errors use:

```json
{
  "status": "error",
  "code": "AUTHENTICATION_REQUIRED",
  "requestId": "…"
}
```

Clients must key on HTTP status and stable `code` values, not message text.

`429 RATE_LIMITED` includes `Retry-After` (seconds) and `x-osva-request-id`. It is abuse protection, not a billing quota. Official TypeScript/Python SDKs and the CLI (via the Node SDK) do not automatically retry `429`. `503 SERVICE_UNAVAILABLE` is used when the Valkey rate-limit store is down; it is not a throttle signal.

Machine callers remain the API-key `RequestPrincipal` (`subjectId`, `workspaceId`, `role`, `authenticationMethod: API_KEY`). Human sessions use separate principal types and fixed workspace roles; public product JSON does not expose organization billing or invitation fields.

## Compatibility within `/v1`

Generally safe:

- new endpoint;
- new optional request field;
- new optional response metadata clients can ignore;
- additive enum values (still risky for exhaustive clients);
- internal implementation changes preserving semantics.

Breaking:

- removing or renaming fields/endpoints;
- changing field types or meaning;
- changing identity or workspace semantics;
- changing pagination ordering contracts;
- making optional request fields required;
- incompatible error-code changes.

Breaking `/v1` changes require `/v2` or a documented major transition.

## Machine-enforced baseline

Route existence: `apps/web/src/v1-route-inventory.ts` (+ HTTP probe parity test).

Security baseline: `apps/web/src/v1-rest-compatibility-baseline.ts` freezes method, path, authentication requirement, minimum authorization action, and resource family. CI fails if a stable route disappears or its security classification changes without updating the baseline.

## SDK expectations

- TypeScript: `new OsvaClient({ baseUrl, apiKey })`.
- Python: `OSVAClient(base_url=…, api_key=…)`.
- CLI: `OSVA_BASE_URL`, `OSVA_API_KEY` (no `OSVA_WORKSPACE_ID` security context).

## Versioning and deprecation

Follow `docs/architecture/COMPATIBILITY_AND_MIGRATION.md` for contract versioning and deprecation windows.

## Evaluation suites and batch runs (M13.7 / M13.7.5)

Canonical JSON shapes: `@osva-ai/contracts` Zod schemas in `packages/contracts/src/schemas/evaluation-suite.ts`, `evaluation-quality-gate.ts`, and `evaluation.ts`. HTTP mapping: `apps/web/src/evaluation-http.ts`.

Evaluation coordinates **ordinary child Runs** per case; there is no separate evaluation worker. Batch launch, scoring, usage aggregation, and quality gates are described in [`../architecture/flows/evaluation-run.md`](../architecture/flows/evaluation-run.md).

### Authorization (machine API key)

| Route pattern | Method | Minimum action |
| --- | --- | --- |
| `/v1/evaluation-suites` | GET | READ |
| `/v1/evaluation-suites` | POST | WRITE |
| `/v1/evaluation-suites/:evaluationSuiteId` | GET | READ |
| `/v1/evaluation-suites/:evaluationSuiteId/versions` | GET | READ |
| `/v1/evaluation-suites/:evaluationSuiteId/versions` | POST | WRITE |
| `/v1/evaluation-suites/:evaluationSuiteId/versions/:evaluationSuiteVersionId` | GET | READ |
| `/v1/evaluation-runs` | GET | READ |
| `/v1/evaluation-runs` | POST | **EXECUTE** |
| `/v1/evaluation-runs/:evaluationRunId` | GET | READ |
| `/v1/evaluation-runs/:evaluationRunId/case-results` | GET | READ |

Foreign workspace IDs return **404** `RESOURCE_NOT_FOUND` (including gated runs and assessments). In-workspace RBAC failures return **403** `PERMISSION_DENIED`.

Schema validation failures on JSON bodies or list query parameters return **400** with `{ "status": "invalid_request" }` (not the structured error envelope above).

### Evaluation suites

**`GET /v1/evaluation-suites`** — list suites in the workspace.

Response `200`:

```json
{
  "items": [
    {
      "id": "…",
      "workspaceId": "…",
      "key": "my-suite",
      "name": "My Suite",
      "description": "optional",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

**`POST /v1/evaluation-suites`** — create suite metadata (cases are added via version append).

Request:

```json
{
  "key": "my-suite",
  "name": "My Suite",
  "description": "optional"
}
```

Response **201**: `evaluationSuiteResource` (same fields as list item).

**`GET /v1/evaluation-suites/:evaluationSuiteId`** — response **200**: single suite resource.

### Evaluation suite versions (immutable)

**`GET /v1/evaluation-suites/:evaluationSuiteId/versions`** — response **200**:

```json
{ "items": [ /* evaluationSuiteVersionResource */ ] }
```

**`POST /v1/evaluation-suites/:evaluationSuiteId/versions`** — append a new immutable version with one or more cases.

Request:

```json
{
  "cases": [
    {
      "key": "case-a",
      "name": "optional display name",
      "input": {},
      "expected": {},
      "evaluator": {
        "type": "JSON_EXACT_MATCH",
        "expected": {}
      }
    }
  ]
}
```

- `evaluator.type` is one of the deterministic A1 evaluators (see `evaluatorConfigSchema` and `docs/implementation/A1_DETERMINISTIC_EVALUATORS.md`). Direct `POST /v1/evaluations` remains **`JSON_EXACT_MATCH`** only.
- `input`, `expected`, and evaluator `expected` are JSON values.

Response **201**:

```json
{
  "id": "…",
  "evaluationSuiteId": "…",
  "version": 1,
  "cases": [
    {
      "id": "…",
      "evaluationSuiteVersionId": "…",
      "key": "case-a",
      "name": "optional",
      "input": {},
      "expected": {},
      "evaluator": { "type": "JSON_EXACT_MATCH", "expected": {} },
      "createdAt": "2026-01-01T00:00:00.000Z"
    }
  ],
  "createdAt": "2026-01-01T00:00:00.000Z"
}
```

**`GET /v1/evaluation-suites/:evaluationSuiteId/versions/:evaluationSuiteVersionId`** — response **200**: single version resource (includes embedded cases).

### Evaluation batch launch

**`POST /v1/evaluation-runs`** — start a batch evaluation against an immutable suite version and a target agent or workflow version.

Request:

```json
{
  "evaluationSuiteVersionId": "…",
  "targetType": "AGENT_VERSION",
  "targetVersionId": "…",
  "qualityGatePolicy": {
    "schemaVersion": 1,
    "rules": [
      { "metric": "PASS_RATE", "operator": "MIN", "threshold": 1 }
    ]
  }
}
```

- `targetType`: `AGENT_VERSION` | `WORKFLOW_VERSION`.
- `targetVersionId`: agent version id or workflow version id matching `targetType`.
- `qualityGatePolicy` is **optional**. When omitted, responses omit `qualityGate`.

Policy rules (at most **16**, one rule per metric, no duplicates):

| Metric | Operator | Threshold |
| --- | --- | --- |
| `PASS_RATE` | MIN | unit rate `[0, 1]` |
| `QUALITY_SCORE` | MIN | unit rate `[0, 1]` |
| `COMPLETION_COVERAGE` | MIN | unit rate `[0, 1]` |
| `ERROR_COUNT` | MAX | non-negative integer |
| `ESTIMATED_COST_USD_MICROS` | MAX | non-negative integer (USD **micros**, priced subtotal only) |
| `DURATION_MS` | MAX | non-negative integer |

Invalid policy (unknown metric, duplicate metric, threshold out of range, empty rules) → **400** `invalid_request`.

Response **201**: `evaluationRunDetailResource` (run fields + `summary` + optional `qualityGate`). See below.

### Evaluation comparisons (A5)

Workspace-scoped comparison of two terminal **evaluation runs** on the same immutable suite version. Pairwise judging and regression assessment are advisory; **`PROMOTE` does not deploy or replace agents**.

| Method | Path | Auth | Minimum human permission (session) |
| --- | --- | --- | --- |
| `POST` | `/v1/evaluation-comparisons` | API key or human session | `EXECUTE` |
| `GET` | `/v1/evaluation-comparisons` | API key or human session | `READ` |
| `GET` | `/v1/evaluation-comparisons/:comparisonId` | API key or human session | `READ` |
| `GET` | `/v1/evaluation-comparisons/:comparisonId/pairwise-results` | API key or human session | `READ` |
| `GET` | `/v1/evaluation-comparisons/:comparisonId/assessment` | API key or human session | `READ` |
| `GET` | `/v1/evaluation-comparisons/:comparisonId/human-reviews` | API key or human session | `READ` |
| `POST` | `/v1/evaluation-comparisons/:comparisonId/human-reviews` | **Human session only** | `WRITE` |
| `GET` | `/v1/evaluation-comparisons/:comparisonId/calibration` | API key or human session | `READ` |

**Create (`POST /v1/evaluation-comparisons`)** body: `createEvaluationComparisonRequestSchema` — `baselineEvaluationRunId`, `candidateEvaluationRunId`, `policy` (`evaluationComparisonPolicyV1Schema`), optional `pairwise`. Workspace is taken from the authenticated scope (never from the body). Idempotent on the baseline/candidate run pair (repeated create returns the existing comparison). Invalid policy, non-terminal runs, or suite version mismatch → **400** `invalid_request` with `code` when applicable. Foreign workspace runs → **404** `RESOURCE_NOT_FOUND`.

**Human review (`POST …/human-reviews`)** body: `submitEvaluationComparisonHumanReviewRequestSchema` — `evaluationCaseId`, `decision` (`BASELINE_BETTER` \| `CANDIDATE_BETTER` \| `TIE` \| `UNSURE`), optional `rationale`, optional `supersedesRevisionId`. **Reviewer identity is derived from the human session**; fields such as `reviewerUserId`, `userId`, or `actorUserId` in the body are rejected (**400**). API keys receive **403** `PERMISSION_DENIED`. Mutating human requests require a **trusted browser `Origin`** (same CSRF rules as other human session writes). Reviews are **append-only**; corrections reference `supersedesRevisionId` (conflict **409** when two corrections race on the same revision). Successful submission may append a `evaluation_comparison.human_review_submitted` security audit event (mandatory when audit persistence is wired; failures propagate).

**List comparisons** supports cursor pagination (`limit`, `cursor`, filters: `status`, `evaluationSuiteVersionId`, baseline/candidate run ids). Responses use `evaluationComparisonListResourceSchema` / `evaluationComparisonResourceSchema`.

**Calibration** uses effective human reviews and persisted pairwise preferences; when no eligible labels exist, `unavailableReason` is set (no fabricated agreement).

**TypeScript SDK:** `client.evaluationComparisons` supports create, list, get, listPairwiseResults, getAssessment, listHumanReviews, getCalibration. **No SDK method submits human reviews** (API-key clients cannot impersonate reviewers).

**Console:** No comparison UI in A5.2.

### Evaluation run lifecycle

Run `status` values: `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`.

**`GET /v1/evaluation-runs/:evaluationRunId`** — response **200**: `evaluationRunDetailResource`.

**`GET /v1/evaluation-runs`** — cursor-paginated list of runs (**without** `summary` or `qualityGate` on each item).

Query parameters (all optional):

| Parameter | Description |
| --- | --- |
| `limit` | Positive integer, default **50**, max **100** |
| `cursor` | Opaque cursor from prior `nextCursor` |
| `evaluationSuiteId` | Filter by suite |
| `evaluationSuiteVersionId` | Filter by suite version |
| `agentVersionId` | Filter when target is an agent version |
| `status` | Filter by run status |

Response **200**:

```json
{
  "items": [ /* evaluationRunResource */ ],
  "nextCursor": "optional"
}
```

**`GET /v1/evaluation-runs/:evaluationRunId/case-results`** — response **200**:

```json
{
  "items": [
    {
      "id": "…",
      "evaluationRunId": "…",
      "evaluationCaseId": "…",
      "runId": "…",
      "outcome": "PASS",
      "evaluatorResults": {},
      "createdAt": "2026-01-01T00:00:00.000Z",
      "completedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

Case `outcome`: `PASS` | `FAIL` | `ERROR`.

### Run detail: summary (deterministic scoring + usage)

Every **`GET /v1/evaluation-runs/:id`** and **`POST /v1/evaluation-runs`** detail includes `summary`:

| Field | Meaning |
| --- | --- |
| `totalCases` | Cases on the pinned suite version |
| `pendingCases` | Not yet reconciled |
| `runningCases` | Reserved (currently **0** in aggregation) |
| `completedCases` | Reconciled case results |
| `passedCases` / `failedCases` / `errorCases` | Outcome counts |
| `passRate` | `passedCases / totalCases` |
| `completionCoverage` | `min(completedCases, totalCases) / totalCases` |
| `validScoredCaseCount` | PASS/FAIL cases contributing to quality score |
| `qualityScore` | Mean of per-case scores (PASS=1, FAIL=0); **omitted** when no scored cases |
| `durationMs` | Wall time from first to last case completion when measurable; **omitted** when unknown |
| `inputTokens` / `outputTokens` | Sum across child RunAttempts (MODEL steps) |
| `pricedCostUsdMicros` | Sum of priced MODEL step estimates (micros) |
| `unpricedModelCalls` | MODEL steps lacking a price |
| `usageMeasured` | `false` when no measurable usage was found |

Usage and cost are **aggregates** for observability and gate rules; they are not billing invoices.

### Quality gate policy and assessment

When `qualityGatePolicy` was supplied at launch, responses include:

```json
{
  "qualityGate": {
    "policy": { "schemaVersion": 1, "rules": [] },
    "assessment": {
      "schemaVersion": 1,
      "overallVerdict": "INDETERMINATE",
      "lifecycleVerdict": "INDETERMINATE",
      "ruleResults": [],
      "assessedAt": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

- When no policy was configured, **`qualityGate` is omitted** entirely.
- `assessment` may be omitted only when policy exists but assessment is not yet materialized; in practice non-terminal gated runs include a **preview** `assessment`.
- **`overallVerdict` is never `PASS` on preview reads** until a terminal assessment is persisted (see architecture flow).

**Verdicts:** `PASS`, `FAIL`, `INDETERMINATE`.

**Rule `reasonCode` values:** `THRESHOLD_SATISFIED`, `THRESHOLD_VIOLATED`, `MISSING_EVIDENCE`, `COST_INCONCLUSIVE_UNPRICED`, `LIFECYCLE_INCOMPLETE`, `LIFECYCLE_RUN_FAILED`, `LIFECYCLE_RUN_CANCELLED`.

**Lifecycle vs gate:** `lifecycleVerdict` reflects evaluation run status (`COMPLETED` required for PASS). `overallVerdict` combines lifecycle with threshold results. A **COMPLETED** run can still **FAIL** or be **INDETERMINATE** on metrics (for example pass rate below minimum). **`FAILED` / `CANCELLED` runs gate FAIL** regardless of case metrics.

**Missing evidence:** Rules on `QUALITY_SCORE` or `DURATION_MS` yield **INDETERMINATE** when the summary omits those fields. **`ESTIMATED_COST_USD_MICROS`** is **INDETERMINATE** when `unpricedModelCalls > 0` even if the priced subtotal is under threshold; exceeding the priced subtotal still **FAILs**.

Terminal **COMPLETED** runs persist one immutable row in `evaluation_run_gate_assessments` (migration **`0029_evaluation_quality_gate_slice`**). Subsequent GETs return the stored assessment.

### Builder proposals (M20.3 — natural-language draft)

Canonical JSON shapes: domain types and compiler in `packages/domain/src/builder/`; HTTP mapping: `apps/web/src/builder-http.ts`. These endpoints produce or validate a **workspace-scoped `BuilderProposalV1` draft** only; they **do not** publish workflows or agent versions, enqueue runs, or execute tools.

#### Authorization (workspace scope)

| Route pattern | Method | Minimum action |
| --- | --- | --- |
| `/v1/builder/proposals/generate` | POST | **EXECUTE** (cost-bearing model inference) |
| `/v1/builder/proposals/refine` | POST | **EXECUTE** (cost-bearing model inference) |
| `/v1/builder/proposals/validate` | POST | READ |

#### **`POST /v1/builder/proposals/generate`**

Request (body fields beyond `userInstruction` are optional; see domain contract):

```json
{
  "userInstruction": "…",
  "generationModelProfileVersionId": "optional model profile version id"
}
```

- Responses use the M20.2 **`GenerateBuilderProposalResultV1`** envelope (`ok: true` with proposal metadata, or `ok: false` with a typed generation failure). Provider-facing failures may surface as **422** with that structured body (not a generic error envelope).
- Long-running generation uses an extended request/response timeout on the control plane (see `BUILDER_GENERATION_REQUEST_TIMEOUT_MS` in `builder-http.ts`); clients should not apply a shorter default than this path.

#### **`POST /v1/builder/proposals/refine`**

Request:

```json
{
  "currentProposal": { /* BuilderProposalV1 */ },
  "refinementInstruction": "…",
  "generationModelProfileVersionId": "optional",
  "expectedBaseProposalDigest": "sha256:…",
  "conversationalHistory": ["optional bounded UX strings"]
}
```

- Applies M20.5 `RefineBuilderProposalFromNaturalLanguage`: validates the current proposal, checks `expectedBaseProposalDigest`, calls ModelGateway for a full candidate proposal, runs the same compiler gates as generation, and returns a deterministic `changes` object (never model-authored).
- **`STALE_BASE_PROPOSAL_DIGEST`**: **422** when the digest does not match the server-canonical current proposal.

#### **`POST /v1/builder/proposals/validate`**

Request:

```json
{
  "proposal": { /* BuilderProposalV1 */ }
}
```

- Loads the **authorized workspace capability catalog** and runs `compileBuilderProposalPrePublication`. **No** ModelGateway call and **no** database writes.
- Returns structured compiler issues and preview-oriented metadata on success; invalid JSON or parse failures return **400** `invalid_request`.

#### **`POST /v1/builder/publications/prepare`**

- Read-only publication preflight: permission checks (agent + workflow **WRITE**), catalog load, compiler, registry conflict checks, server-computed `planDigest`. **No** database writes.

#### **`POST /v1/builder/publications`**

- Confirmed publication: requires `confirm: true`, `expectedPlanDigest`, `idempotencyKey`, and proposal body. Atomically creates NEW agents, workflow, receipt, and audit row. **201** on first commit, **200** on idempotent replay. **409** on stale digest or idempotency conflict.

#### **`GET /v1/builder/publications/:publicationId`**

- Returns persisted publication receipt for the workspace (**READ** on workflow resource).

### Workspace inference budget (B5.5C.3 — activation)

Policy CRUD and usage endpoints remain **READ**/**ADMIN** as documented in the control-plane inference-budget HTTP module. Activation mutations are additionally gated server-side by **`OSVA_INFERENCE_BUDGET_ACTIVATION_ENABLED`** (default **false**). When the gate is off, **GET** configuration/usage/activation still succeed; **POST** activate/disable return **403**.

| Route | Method | Minimum action | Body |
| --- | --- | --- | --- |
| `/v1/workspace-inference-budget/configuration` | GET | READ | — |
| `/v1/workspace-inference-budget/activation` | GET | READ | — |
| `/v1/workspace-inference-budget/period-usage` | GET | READ | Optional `periodKey` query |
| `/v1/workspace-inference-budget/activate` | POST | ADMIN | `{ "policyVersionId": "…" }` — explicit immutable version; idempotent when already active |
| `/v1/workspace-inference-budget/disable` | POST | ADMIN | `{}` — idempotent when already disabled |

Successful activate/disable responses return the workspace configuration envelope including `activation`, `runtimePolicy`, and `activationMutationsPermitted`. Disabling does not erase ledger liability or in-flight reservations.

### Managed credentials (CRED — workspace provider keys)

Canonical JSON shapes: `@osva-ai/contracts` Zod schemas in `packages/contracts/src/schemas/managed-credential.ts`. HTTP mapping: `apps/web/src/managed-credential-http.ts`. Encryption and lifecycle rules: [ADR-014](../adr/ADR-014-managed-credential-encryption.md), [`SECRET_RESOLVER_CONTRACT.md`](SECRET_RESOLVER_CONTRACT.md).

Provider API keys are stored as **immutable credential versions** with AES-256-GCM ciphertext in PostgreSQL. Responses expose metadata only (ids, `keyId`, `encryptionFormatVersion`, optional `approvedCustomEndpoint`). **Plaintext secrets are never returned** on these routes.

When the process has no configured master key (`OSVA_CREDENTIAL_MASTER_KEY_*`), create, rotate, and resolve fail closed with **503** `SERVICE_UNAVAILABLE` (processes may still start). Web and worker must use the **same** key bytes and `OSVA_CREDENTIAL_KEY_ID`.

Connection versions reference managed keys via `SecretReference` `{ "source": "managed", "key": "managed", "credentialId", "credentialVersionId" }` (see contracts). Rotating a credential appends a new version; published connection versions keep the prior binding until a new connection version is appended.

#### Authorization (machine API key or human session with control-plane scope)

| Route | Method | Minimum action | Notes |
| --- | --- | --- | --- |
| `/v1/managed-credentials` | GET | READ | List credential metadata for the workspace |
| `/v1/managed-credentials` | POST | WRITE (+ **ADMIN** if `allowsCustomEndpoints: true`) | Create credential + version 1; optional `idempotencyKey` |
| `/v1/managed-credentials/:credentialId` | GET | READ | Credential + version metadata (no ciphertext) |
| `/v1/managed-credentials/:credentialId/versions` | POST | WRITE (+ **ADMIN** if custom endpoint flags) | Rotate: new immutable version |
| `/v1/managed-credentials/:credentialId/versions/:versionId/revoke` | POST | ADMIN | Revoke single version; audited; no secret in logs |
| `/v1/managed-credentials/:credentialId/disable` | POST | ADMIN | Disable credential (all versions unusable for new resolution) |
| `/v1/managed-credentials/:credentialId/enable` | POST | ADMIN | Re-enable after disable |
| `/v1/managed-credentials/:credentialId/revoke` | POST | ADMIN | Revoke credential (terminal) |

#### Request bodies (summary)

**POST `/v1/managed-credentials`** — `name`, `purpose` (`PROVIDER_API_KEY`), `provider` (`OPENAI` \| `ANTHROPIC` \| `GEMINI`), `secret`, optional `allowsCustomEndpoints`, optional `approvedCustomEndpoint`, optional `idempotencyKey`.

**POST `…/versions`** — `secret`, optional `allowsCustomEndpoints`, optional `approvedCustomEndpoint`, optional `idempotencyKey`.

Lifecycle **POST** routes (`disable`, `enable`, `revoke`, `…/revoke`) accept an empty JSON object `{}`.

Successful create/rotate returns **201** (or **200** on idempotent replay) with `{ credential, version }` metadata. Invalid JSON or schema violations return **400** `invalid_request`.

The Console BFF proxies create/rotate for human sessions; **version revoke** is web API only in this slice ([`../deployment/CONFIGURATION.md`](../deployment/CONFIGURATION.md)).

### Execution lifecycle (not exposed as separate endpoints)

After **POST /v1/evaluation-runs**, the control plane enqueues one child **Run** per case. Progress is observed via run status, **`case-results`**, and **`summary`** on the evaluation run detail. There is no cancel/patch evaluation-run endpoint in V1 HTTP today.
