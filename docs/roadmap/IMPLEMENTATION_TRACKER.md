# Implementation Tracker

Status is recorded after locally verifiable checks for each slice.

## Stage 0

- ✅ 0.1 Monorepo, packages, and public contracts
- ✅ 0.2 Domain model and state machines
- ✅ 0.3 Memory adapters and fakes
- ✅ 0.4 JobQueue and RuntimeAdapter test adapters
- ✅ 0.5 PostgreSQL persistence
- ✅ 0.6 Orchestration and runtime-core walking skeleton
- ✅ 0.7 Web and Worker process shells
- ✅ 0.8 Local Infrastructure, CI, and Stage 0 Acceptance

## Stage 1

- ✅ 1.1 Agent Registry and Version Management
- ✅ 1.2 Run Lifecycle API and Persistence Hardening
- ✅ 1.3 BullMQ + Valkey Queue Adapter and ExecutionWorker
- ✅ 1.4 Trusted TypeScript Runtime
- ✅ 1.5 Model Gateway and First Provider
- ✅ 1.6 Tool Gateway and Internal Tools
- ✅ 1.7 RunSteps, Usage/Cost, and JSON_EXACT_MATCH Evaluation
- ✅ 1.8 Recurring Scheduling

## Stage 2

- ✅ 2.1 Workflow Registry, WorkflowVersion, and Sequential Execution
- ✅ 2.2 Branch and parallel workflow nodes
- ✅ 2.3 Multi-agent composition and approval primitive
- ✅ 2.4 Runtime Protocol and Remote HTTP runtime
- ✅ 2.5 Node SDK, Python SDK, CLI, and public SDK surface
- ✅ 2.6 Additional model providers
- ✅ 2.7 MCP client and connector foundation
- ✅ 2.8 Memory namespaces and EvaluationSuites
- ✅ 2.9A OpenTelemetry foundation
- ✅ 2.9B Basic AI Office
- ✅ 2.9C Community Beta readiness

## Stage 3

- ✅ 3.1 Container Runtime and Execution Isolation
- ✅ 3.2 Durable workflow semantics
- ✅ 3.3 Durable workflow backend
- ✅ 3.4 Artifact storage
- ✅ 3.5 Knowledge retrieval
- ✅ 3.6 MCP server + connector SDK
- ✅ 3.7 API security and stability
- ✅ 3.8 OSS 1.0 deployment and release packaging (OSS 1.0 implementation and release acceptance complete)

## Totals

- Stage 0: 8/8 complete
- Stage 1: 8/8 complete
- Stage 2: 9/9 complete
- Stage 3: 8/8 complete
- Overall: 33/33 OSS 1.0 slices complete

**Community Beta:** complete
**OSS 1.0:** OSVA 1.0.0 release (33/33 slices; in-repo gates and Linux release-readiness CI verified; registry artifact availability depends on publication)

## Post-1.0 Community (in-repository)

- ✅ M7 Canonical dependency-adoption example and operator commands
- ✅ M8 Product Console (agents, workflow builder, runs, artifacts)
- ✅ M9.7 Production acceptance harness and sanitized evidence matrix
- ✅ M10 Developer experience and release packaging (through M10.4 published **`1.1.0-rc.2`**)
- ✅ M11 Human identity, authentication, and Console human sessions (Slices 1–3) — [`../operations/M11_CLOSEOUT_SUMMARY.md`](../operations/M11_CLOSEOUT_SUMMARY.md)
- ✅ M12 Model, Tool and Connector Capability Foundation
  - ✅ M12.1 Model provider connections and self-hosted model foundation — [`../operations/M12_1_ACCEPTANCE_SUMMARY.md`](../operations/M12_1_ACCEPTANCE_SUMMARY.md)
  - ✅ M12.2 Tool/connector management and MCP discovery — [`../operations/M12_2_ACCEPTANCE_SUMMARY.md`](../operations/M12_2_ACCEPTANCE_SUMMARY.md)
  - ✅ M12.3 Cross-capability integration and self-hosted acceptance — [`../operations/M12_3_ACCEPTANCE_SUMMARY.md`](../operations/M12_3_ACCEPTANCE_SUMMARY.md)
  - ✅ M12.4 External ecosystem and registered artifact storage — [`../operations/M12_4_CLOSEOUT_SUMMARY.md`](../operations/M12_4_CLOSEOUT_SUMMARY.md)
- ✅ M13 No-code product Console (Agent, Knowledge, Workflow, Testing studios) — [`../operations/M13_CLOSEOUT_SUMMARY.md`](../operations/M13_CLOSEOUT_SUMMARY.md) · [`../operations/M13_ACCEPTANCE_SUMMARY.md`](../operations/M13_ACCEPTANCE_SUMMARY.md)
  - ✅ M13.1A Declarative agent manifest contracts — [`../adr/ADR-009-declarative-agent-runtime.md`](../adr/ADR-009-declarative-agent-runtime.md)
  - ✅ M13.2 Declarative runtime adapter (`@osva/adapters-runtime-declarative`)
  - ✅ M13.3 No-code Agent Studio — `apps/console/test/integration/m13-3-browser.integration.test.ts`
  - ✅ M13.4 Workspace overview and onboarding shell — `apps/console/test/integration/m13-4-browser.integration.test.ts`
  - ✅ M13.5 Knowledge and memory studio shell — `apps/console/test/integration/m13-5-browser.integration.test.ts`
  - ✅ M13.5.1 Automated branch verification gate — `scripts/verification/branch-impact.mjs`
  - ✅ M13.6 No-code workflow builder — `apps/console/test/integration/m13-6-browser.integration.test.ts`
  - ✅ M13.7 Testing Studio
    - ✅ M13.7.1 Testing Studio landing — `apps/console/test/testing-studio-page.test.tsx`, `apps/console/test/integration/m13-7-2-browser.integration.test.ts`
    - ✅ M13.7.2 Agent Playground — `apps/console/test/integration/m13-7-2-browser.integration.test.ts`
    - ✅ M13.7.3 Test suite builder — `apps/console/test/integration/m13-7-3-browser.integration.test.ts`
    - ✅ M13.7.4 Batch evaluation launch and results — `apps/console/test/integration/m13-7-4-browser.integration.test.ts`
    - ✅ M13.7.5 Scoring and safety gates (Slices A–D) — [`../operations/M13_7_5_CLOSEOUT_SUMMARY.md`](../operations/M13_7_5_CLOSEOUT_SUMMARY.md) · [`../operations/M13_7_5_ACCEPTANCE_SUMMARY.md`](../operations/M13_7_5_ACCEPTANCE_SUMMARY.md)
- ✅ M14 Security hardening and closeout (Community **`1.1.0-rc.4`** security line) — [`../operations/M14_7_SECURITY_CLOSEOUT.md`](../operations/M14_7_SECURITY_CLOSEOUT.md) · merged **`main`** through PR **#51–#55** (`da9fb21` M14.1 → `6228f91` M14.5–M14.7)
  - ✅ M14.0 Security audit and evidence reconciliation (prerequisite) — cited in [`../operations/M14_1_ACCEPTANCE_SUMMARY.md`](../operations/M14_1_ACCEPTANCE_SUMMARY.md)
  - ✅ M14.1 Tool and MCP authorization hardening — [`../operations/M14_1_ACCEPTANCE_SUMMARY.md`](../operations/M14_1_ACCEPTANCE_SUMMARY.md) · PR **#51**
  - ✅ M14.2 Human auth CSRF origins and session rate limits — [`../operations/M14_2_ACCEPTANCE_SUMMARY.md`](../operations/M14_2_ACCEPTANCE_SUMMARY.md) · PR **#52**
  - ✅ M14.3 Runtime capability tokens and listener bind hardening — [`../operations/M14_3_ACCEPTANCE_SUMMARY.md`](../operations/M14_3_ACCEPTANCE_SUMMARY.md) · PR **#53**
  - ✅ M14.4 Adversarial acceptance fixtures and tests — [`../operations/M14_4_ACCEPTANCE_SUMMARY.md`](../operations/M14_4_ACCEPTANCE_SUMMARY.md) · PR **#54**
  - ✅ M14.5 Operation-bound human approval security — [`../operations/M14_5_ACCEPTANCE_SUMMARY.md`](../operations/M14_5_ACCEPTANCE_SUMMARY.md) · migration **`0030_approval_operation_binding_slice`** · PR **#55**
  - ✅ M14.6 Security audit durability and incident response — [`../operations/M14_6_ACCEPTANCE_SUMMARY.md`](../operations/M14_6_ACCEPTANCE_SUMMARY.md) · [`../operations/SECURITY_INCIDENT_RESPONSE.md`](../operations/SECURITY_INCIDENT_RESPONSE.md) · PR **#55**
  - ✅ M14.7 Security closeout — [`../operations/M14_7_SECURITY_CLOSEOUT.md`](../operations/M14_7_SECURITY_CLOSEOUT.md) · PR **#55** · `release-readiness` **success** on merge commit **`6228f910e0c4ad64a68dec15be4b8e92051775d0`**

**Release baseline (M15.1):** Git tag **`v1.1.0-rc.4`** → **`cd38eea46b8ee44bb099ccf307818cfcd348f50b`** (`fix(security): remediate RC4 dependency vulnerabilities (#58)`). Repository **`VERSION`**: **`1.1.0-rc.4`**. Drizzle journal head: **`0030_approval_operation_binding_slice`**.

## M15 — Production adoption and operational experience

See [`../implementation/M15-PRODUCTION-ADOPTION-OPERATIONAL-EXPERIENCE.md`](../implementation/M15-PRODUCTION-ADOPTION-OPERATIONAL-EXPERIENCE.md) · [`../operations/M15_ACCEPTANCE_SUMMARY.md`](../operations/M15_ACCEPTANCE_SUMMARY.md) · [`../operations/M15_CLOSEOUT_SUMMARY.md`](../operations/M15_CLOSEOUT_SUMMARY.md).

- ✅ M15.1 Baseline and roadmap reconciliation (documentation) — PR **#59** → **`6716b83`**
- ✅ M15.2 Evaluation Studio browser acceptance — PR **#60** → **`c313e1e`** · `m13-7-5-browser.integration.test.ts`
- ✅ M15.3 Operator experience hardening — PR **#61** → **`f2a80e0`** · operator diagnostics Console unit tests
- ✅ M15.4 Unified adoption acceptance — PR **#62** → **`045122e`** · [`../operations/M15_4_ACCEPTANCE_SUMMARY.md`](../operations/M15_4_ACCEPTANCE_SUMMARY.md) · **`full`** profile **PASS** (operator evidence **2026-10-28**)
- ✅ M15.5 Production adoption closeout — acceptance/closeout summaries; release inventory reconciled (PyPI/GHCR/M10.4E **pending**)

**M15 acceptance vs distribution:** Milestone **acceptance** is **complete (scoped)**. RC.4 **npm** publication is **complete**; **PyPI**, **GHCR**, and **M10.4E** registry-only replay remain **open** (not production-deployment certification for all channels).

## M16 — Installer, lifecycle, and external-consumer acceptance

See [`../release/M16_5B_RELEASE_VERSION_MATRIX.md`](../release/M16_5B_RELEASE_VERSION_MATRIX.md) · [`../release/M16_EXTERNAL_CONSUMER_ACCEPTANCE.md`](../release/M16_EXTERNAL_CONSUMER_ACCEPTANCE.md).

- ✅ M16.1–M16.2 Installation and preflight — PR **#70** → **`2b4bef8`**
- ✅ M16.3 First-agent Console experience — PR **#71** → **`bf9e933`** · [`../operations/M16_3_ACCEPTANCE_SUMMARY.md`](../operations/M16_3_ACCEPTANCE_SUMMARY.md)
- ✅ M16.4 Platform lifecycle and upgrade CLI — PR **#72** → **`f66d09c`**
- ✅ M16.5B Distribution and registry acceptance — PR **#73–#74** → **`20dbdb8`**, **`812c8ab`**

**Platform baseline (M16):** **`1.1.1`** (GHCR/PyPI) · npm **`@osva-ai/*@1.1.2`** · registry target **`m16-111`** (`registryArtifactsReady: true`).

## M17 — Real-world agent adoption and public distribution

See [`../implementation/M17-REAL-WORLD-AGENT-ADOPTION-AND-PUBLIC-DISTRIBUTION.md`](../implementation/M17-REAL-WORLD-AGENT-ADOPTION-AND-PUBLIC-DISTRIBUTION.md) · [`../operations/M17_ACCEPTANCE_SUMMARY.md`](../operations/M17_ACCEPTANCE_SUMMARY.md) · [`../operations/M17_CLOSEOUT_SUMMARY.md`](../operations/M17_CLOSEOUT_SUMMARY.md).

- ✅ M17.2 SDK model profile, connector, and tool resources — PR **#75** → **`3270f55`**
- ✅ M17.2–M17.7 Published SDK, Example 19, and `@osva-ai/connector-npm@0.1.0` — operator/registry evidence (acceptance summary §2)
- ✅ M17.5 npm **1.1.3** SDK distribution readiness — PR **#76** → **`9a78874`** · [`../release/M17_5_SDK_RELEASE_READINESS.md`](../release/M17_5_SDK_RELEASE_READINESS.md)
- ✅ M17.8 REMOTE_HTTP local setup + real-world integration acceptance — PR **#77** → **`6cdf1d7`** · run id **`a409acad-b3be-47d1-97fc-689158f39b54`**
- ✅ M17.9 Coordinated npm **1.1.4** release — PR **#78** → **`f9fa20e`** · [`../release/M17_9_NPM_RELEASE_READINESS.md`](../release/M17_9_NPM_RELEASE_READINESS.md)
- ✅ M17 closeout — acceptance/closeout summaries; npm **`latest`** / **`stable-candidate`** → **1.1.4**

**M17 acceptance vs distribution:** Milestone **acceptance** is **complete (scoped)**. Platform remains **1.1.1**; public npm line is **1.1.4**; Python SDK remains **1.1.1** on PyPI. M17.9 install smoke **does not** supersede M17.8 workflow evidence. Registry harness default **`m17-114`** (npm **1.1.4**) added in M19.6; **`m16-111`** retained for historical replay.

## M18 — Console UX V2 (product experience)

See [`../operations/M18_ACCEPTANCE_SUMMARY.md`](../operations/M18_ACCEPTANCE_SUMMARY.md) · [`../operations/M18_CLOSEOUT_SUMMARY.md`](../operations/M18_CLOSEOUT_SUMMARY.md).

- ✅ M18.1 Design foundation — shell, tokens, shared UI — PR **#80** → **`028aad3`** · [`../operations/M18_1_ACCEPTANCE_SUMMARY.md`](../operations/M18_1_ACCEPTANCE_SUMMARY.md)
- ✅ M18.2 Adaptive Home — PR **#81** → **`128035d`** · [`../operations/M18_2_ACCEPTANCE_SUMMARY.md`](../operations/M18_2_ACCEPTANCE_SUMMARY.md)
- ✅ M18.3 Outcome discovery and examples catalog — PR **#82** → **`abbc02b`** · [`../operations/M18_3_ACCEPTANCE_SUMMARY.md`](../operations/M18_3_ACCEPTANCE_SUMMARY.md)
- ✅ M18.4 Unified guided onboarding — PR **#83** → **`64bafa1`** · [`../operations/M18_4_ACCEPTANCE_SUMMARY.md`](../operations/M18_4_ACCEPTANCE_SUMMARY.md)
- ✅ M18.5 Agent Studio UX refinement — PR **#84** → **`1747b78`** · [`../operations/M18_5_ACCEPTANCE_SUMMARY.md`](../operations/M18_5_ACCEPTANCE_SUMMARY.md)
- ✅ UX V2.1 Global product shell — PR **#85** → **`bfb6b65`**
- ✅ UX V2.2 Home redesign — PR **#86** → **`380efc0`**
- ✅ UX V2.3 Guided onboarding — PR **#87** → **`77ebeee`**
- ✅ UX V2.4 Agent Studio + V2.5 Workflow Studio — PR **#88–#89** → **`814e9ca`**, **`8fbf032`**
- ✅ UX V2.6 Activity and execution experience — PR **#90** → **`0d8df08`**
- ✅ UX V2.7 Resources and testing experience — PR **#91** → **`b3c20e3`**
- ✅ M18.10 Milestone closeout — acceptance/closeout summaries (feature-complete; integration-profile exception documented)

**M18 acceptance vs verification:** Milestone **feature-complete**. **Combined** local `verify:branch --profile=integration` for the V2.7 diff did **not** achieve **LOCAL_PASS** (M13.7.5 scenario A timeout under combined run; **PASS** in isolation per PR **#91**). Full accessibility/performance certification **not** claimed.

## M19 — Ecosystem readiness

See [`../operations/M19_CLOSEOUT_SUMMARY.md`](../operations/M19_CLOSEOUT_SUMMARY.md) · [`../operations/M19_ECOSYSTEM_READINESS_AUDIT.md`](../operations/M19_ECOSYSTEM_READINESS_AUDIT.md).

- ✅ M19.1 Cross-repository compatibility documentation aligned (**1.1.4** npm / platform **1.1.1**) — osva PR **#94** → **`95d6fb0`**; [osva-examples PR #13](https://github.com/Osva-AI/osva-examples/pull/13) → **`a52892b`**; [osva-connectors PR #14](https://github.com/Osva-AI/osva-connectors/pull/14) → **`f2b2757`**; [osva-adapters PR #11](https://github.com/Osva-AI/osva-adapters/pull/11) → **`f4103ac`**
- ✅ M19.2 Example 19 external-consumer harness — [osva-examples PR #12](https://github.com/Osva-AI/osva-examples/pull/12) → **`9a0ea78`**
- ✅ M19.3 Connector SDK **1.1.4** alignment and **npm publication** — **8** connector packages (Wave 1 + realignment); see [M19 closeout](../operations/M19_CLOSEOUT_SUMMARY.md) §6
- ✅ M19.4 Dual-track examples compatibility documented — Examples **01–18** on **1.0.0**; Example **19** on **`@osva-ai/*@1.1.4`** — [osva-examples PR #13](https://github.com/Osva-AI/osva-examples/pull/13)
- ✅ M19.5 Adapter/sidecar **npm publication** — **`0.1.2`** artifact adapters (**`latest`** promoted) + **`runtime-cli-sidecar@0.1.0`**
- ✅ M19.6 Integration hardening and acceptance — osva PR **#94** + **#96** → **`cb46caf`**; live **`m17-114`** **38/38**; M13.7.5 browser **6/6** + helpers **4/4**

**M19 acceptance vs distribution:** Milestone **complete (scoped)**. Eleven-package npm wave, live registry acceptance, and browser suite executed per [`M19_CLOSEOUT_SUMMARY.md`](../operations/M19_CLOSEOUT_SUMMARY.md). Combined integration-profile Turbo on documentation-only branches is **not** equivalent evidence and was **not** re-run for final closeout.

## M20 — Builder product acceptance (in flight)

M20.7.1–M20.7.3 landed on **`3f634df`**. M20.7.4 work is on **`feat/m20-7-4-claude-builder-acceptance`** (uncommitted at closeout). Combined reviewable PR and **`pnpm verify:ci:clean`** remain human-managed.

- ✅ M20.6 Deterministic builder acceptance — fake OpenAI matrix; [`../operations/M20_6_ACCEPTANCE_SUMMARY.md`](../operations/M20_6_ACCEPTANCE_SUMMARY.md)
- ✅ M20.7.1 Live-ready builder stack (official endpoints, provenance, budgets) — `e054544`
- ✅ M20.7.2 OpenAI live smoke (natural-language, 2 scenarios) — [`../operations/M20_7_2_CLOSEOUT_SUMMARY.md`](../operations/M20_7_2_CLOSEOUT_SUMMARY.md)
- ✅ M20.7.3 Gemini live smoke (natural-language, 2 scenarios) — [`../operations/M20_7_3_CLOSEOUT_SUMMARY.md`](../operations/M20_7_3_CLOSEOUT_SUMMARY.md)
- ✅ M20.7.4 Anthropic live probes — **FUNCTIONAL_ACCEPTANCE_COMPLETE (scoped)**; **not** RELEASE_VERIFICATION_COMPLETE — [`../operations/M20_7_4_CLOSEOUT_SUMMARY.md`](../operations/M20_7_4_CLOSEOUT_SUMMARY.md)

## B5 — Workspace inference budget (ADR-013)

Branch: **`feat/b5-inference-governance`**. See [`../implementation/B5_INFERENCE_BUDGET_ARCHITECTURE.md`](../implementation/B5_INFERENCE_BUDGET_ARCHITECTURE.md) · [`../operations/B5_6B_RELEASE_READINESS.md`](../operations/B5_6B_RELEASE_READINESS.md).

- ✅ B5.1–B5.5 Contracts, DB (`0044`/`0045`), gateway, reconciliation, judge/batch paths — implementation on branch
- ✅ B5.5C.3 Activation gate (default **off**), console + web control plane
- ✅ B5.6A Runtime matrix — Trusted TypeScript, Declarative, REMOTE_HTTP (local integration **PASS**)
- ✅ B5.6B Container K-series — **10/10 PASS** local Docker; K9 streaming **UNSUPPORTED**
- ⏳ **RC human gates** — `verify:ci:clean`, hosted CI, `db:migrations:integrity`, `docker-image-smoke` — **PENDING** (do not mark PASS until operator confirms)

## CRED — Managed credentials and Console Models

Branch: **`feat/managed-credentials`**. See [ADR-014](../adr/ADR-014-managed-credential-encryption.md) · [`../operations/CRED_MANAGED_CREDENTIALS_CLOSEOUT_SUMMARY.md`](../operations/CRED_MANAGED_CREDENTIALS_CLOSEOUT_SUMMARY.md) · [`../contracts/REST_API_V1.md`](../contracts/REST_API_V1.md) § Managed credentials.

- ✅ CRED.1 Workspace-managed provider keys — PostgreSQL ciphertext (`0046`), `@osva/adapters-credential-crypto`, web `/v1/managed-credentials`, worker resolution
- ✅ CRED.2 Security closure — version revoke, approved custom endpoints (`0047`), scoped `OSVA_EXTERNAL_SECRET_GRANTS`, env secret default-deny
- ✅ CRED.3 Model resource lifecycle — archive/restore and dependency-gated delete (`0048`)
- ✅ CRED.4 Model discovery, connectivity verification persistence (`0049`), Console Models setup/update flows (operator-accepted UI for this slice)
- ⏳ **Release / hosted verification** — `verify:pre-push`, hosted CI, full integration-profile obligations — **PENDING** (do not claim milestone **verification-complete** until operator confirms)

**CRED acceptance vs verification:** Implementation on branch; **not** unconditional release qualification. Operator live checks: OpenAI catalog discovery and Anthropic connectivity. **Gemini live connectivity is not verified** in this slice.
