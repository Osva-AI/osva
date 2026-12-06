# Model provider capability matrix (OSVA implemented)

This matrix documents what **OSVA provider adapters implement today**, not what upstream APIs support in general. Status values:

| Status | Meaning |
|--------|---------|
| **Implemented** | Wired in the adapter and used by ModelGateway |
| **Partial** | Limited paths or normalized fields only |
| **Deferred** | Not implemented in OSVA |

Adapters: `@osva/adapters-model-openai`, `@osva/adapters-model-anthropic`, `@osva/adapters-model-gemini`.

| Capability | OpenAI | Anthropic | Google Gemini |
|------------|--------|-----------|---------------|
| Text generation | Implemented (Responses API; Chat Completions for tools/schema/tool-results) | Implemented (Messages API) | Implemented (`generateContent` HTTP) |
| Tool calling | Implemented (Chat Completions path) | Implemented | Implemented |
| Structured JSON output | Implemented (Chat `json_schema`; Responses path not for schema) | Implemented (`output_config.format`) | Implemented (`responseJsonSchema` projection) |
| Provider-reported model identity | Implemented (`response.model` / chat `model` → `invocation.providerReportedModelId`) | Implemented (`message.model`) | Implemented (`modelVersion`) |
| Response / request ID | Implemented (`providerRequestId`, sanitized) | Implemented (`message.id`) | Implemented (`responseId`) |
| Input / output usage | Implemented | Implemented | Implemented |
| Cached-input usage reporting | Implemented (Responses + Chat details) | Implemented (`cache_read_input_tokens` subset) | Implemented (`cachedContentTokenCount` subset of `promptTokenCount`) |
| Cache-write usage reporting | Partial (OpenAI cache-write breakdown not normalized) | Implemented (`cacheWriteInputTokens` from `cache_creation_input_tokens`) | Deferred (no distinct write field normalized) |
| Native prompt-cache configuration | Deferred | Deferred | Deferred |
| Streaming | Deferred | Deferred | Deferred |
| Native asynchronous batch | Deferred | Deferred | Deferred |
| Retry behavior | OpenAI SDK default **2** retries (`OPENAI_SDK_MAX_RETRIES`); connection-resolved adapters use **0** | SDK retries **disabled** (`ANTHROPIC_SDK_MAX_RETRIES = 0`) | No SDK; single HTTP attempt per call |

## Usage normalization notes

- **OpenAI:** `inputTokens` = provider input/prompt total; `cachedInputTokens` is a subset from token details when present.
- **Anthropic:** `inputTokens` = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`; cache read/write are subsets.
- **Gemini:** `promptTokenCount` already includes cached prompt tokens; `cachedInputTokens` must not be added again. Output = `candidatesTokenCount + thoughtsTokenCount`; prefer `totalTokenCount` when consistent.

Internal provenance lives on `ProviderGenerateTextResult.invocation` and is **not** part of the public `GenerateTextResult` contract (F0.1+).

## Model catalog discovery

`GET /v1/model-provider-connections/:connectionId/versions/:connectionVersionId/models` lists models for one saved connection version. The required permission is workspace **READ**. Connectivity tests remain **EXECUTE** and are a separate inference check.

Discovery resolves the connection's credential with purpose `MODEL_PROVIDER_DISCOVERY`. External secret grants still use purpose `MODEL_PROVIDER`, so a model-provider grant covers catalog listing and a connector or runtime grant does not. The browser receives model identifiers and display names only.

A catalog entry does not mean the account can execute that model. OpenAI's list has no capability metadata. Anthropic display names are shown when the list includes them. Gemini `generateContent` in `supportedGenerationMethods` is the only capability OSVA reports, as `generate_text`. Custom gateways that do not implement a compatible list return `provider_model_discovery_catalog_unsupported` so the operator can enter a model identifier manually.

## Model and connection lifecycle

Display names can be renamed without changing immutable model or connection versions. Archive hides a model or provider connection from new agent bindings and new configuration versions. Archive does not revoke a managed API key and does not change an already published agent version. Restore makes the resource selectable again and still requires the current credential, authorization, and provider checks on later use.

Permanent deletion is an administrator action. It is allowed only when no current or historical dependency still needs the resource: agent versions, workflow and builder JSON, evaluation cases, inference routing policies, runs, run steps, batch jobs, inference budget reservations, routing decisions, evaluation records, and model versions that reference a provider connection version. Workflow, builder, evaluation, and routing matches look for a quoted version id inside stored JSON, so an unrelated quoted string equal to a version id can also block deletion. A dependency check can succeed and a later delete can still be rejected if a new reference appears. Deletion does not remove agents, workflows, runs, or audit records, and it does not delete or revoke the managed credential.

## Persistent connectivity verification

Migration **`0049`** stores the last connectivity attempt per **model provider connection version** and per **model profile version** (`TESTING`, `READY`, `FAILED`). Console **Test connection** and model test flows update these rows; the UI can show the latest outcome without re-running a provider call on every page load. Rows are scoped to the immutable version ids and credential binding used at test time. A later credential rotation or new connection version does not retroactively rewrite an older verification row; run test again on the current version when bindings change.

## Related docs

- [Model call flow](./flows/model-call.md)
- Adapters under `adapters/model-openai`, `adapters/model-anthropic`, `adapters/model-gemini`