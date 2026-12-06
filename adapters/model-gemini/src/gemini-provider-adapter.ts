import type {
  ModelConversationMessage,
  ModelStreamEvent,
  ModelToolCall,
} from "@osva-ai/contracts";
import {
  INFERENCE_MODEL_INVOCATION_SOURCES,
  MODEL_ERROR_CODES,
  isCanonicalJsonValue,
} from "@osva-ai/contracts";
import type { ModelStreamEventSource } from "@osva-ai/contracts";
import {
  ModelGatewayError,
  ModelStreamSession,
  buildProviderInvocationMetadata,
  sanitizeProviderModelId,
  sanitizeProviderRequestId,
  toModelStreamUsage,
  type ModelGatewayErrorOptions,
  type ModelFinishReason,
  type ModelProviderAdapter,
  type ProviderGenerateTextResult,
  type ResolvedProviderGenerateTextRequest,
  splitSystemAndConversationMessages,
} from "@osva/model-gateway";

import { normalizeGeminiGenerateContentUsage } from "./gemini-usage.js";

import {
  geminiApiKeyHeaders,
  normalizeGeminiProviderBaseUrl,
} from "./gemini-api-base-url.js";
import { projectJsonSchemaForGeminiResponseJsonSchema } from "./gemini-response-json-schema-projection.js";

export const GEMINI_PROVIDER = "google-gemini" as const;

const DEFAULT_GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiProviderAdapterOptions {
  readonly apiKey: string;
  readonly baseURL?: string;
  readonly fetch?: typeof fetch;
  readonly timeout?: number;
}

export class GeminiProviderAdapter implements ModelProviderAdapter {
  private readonly apiKey: string;
  private readonly baseURL: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeout: number | undefined;

  constructor(options: GeminiProviderAdapterOptions) {
    this.apiKey = options.apiKey;
    this.baseURL = normalizeGeminiProviderBaseUrl(
      options.baseURL ?? DEFAULT_GEMINI_BASE_URL,
    );
    this.fetchImpl = options.fetch ?? fetch;
    this.timeout = options.timeout;
  }

  generateCompletionStream(
    request: ResolvedProviderGenerateTextRequest,
  ): ModelStreamEventSource {
    return {
      [Symbol.asyncIterator]: () =>
        iterateGeminiCompletionStream(
          {
            apiKey: this.apiKey,
            baseURL: this.baseURL,
            fetchImpl: this.fetchImpl,
            timeout: this.timeout,
          },
          request,
        ),
    };
  }

  async generateText(
    request: ResolvedProviderGenerateTextRequest,
  ): Promise<ProviderGenerateTextResult> {
    let body: GeminiGenerateContentBody;
    try {
      body = toGeminiGenerateContentBody(request);
    } catch {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
        "The model provider request failed.",
        {
          provider: GEMINI_PROVIDER,
          providerTransportErrorCategory: "request_construction",
          retryable: false,
        },
      );
    }

    const url = `${this.baseURL}/models/${encodeURIComponent(request.model)}:generateContent`;

    let requestBody: string;
    try {
      requestBody = JSON.stringify(body);
    } catch {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
        "The model provider request failed.",
        {
          provider: GEMINI_PROVIDER,
          providerTransportErrorCategory: "request_serialization",
          retryable: false,
        },
      );
    }

    try {
      const { response } = await fetchWithSignal(
        this.fetchImpl,
        url,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...geminiApiKeyHeaders(this.apiKey),
          },
          body: requestBody,
        },
        request.signal,
        this.timeout,
      );
      const payload = await parseGeminiGenerateContentResponse(response);
      return normalizeGeminiResponse(request, payload);
    } catch (error) {
      if (error instanceof ModelGatewayError) {
        throw error;
      }

      if (error instanceof FetchAbortError) {
        if (error.reason === "timeout") {
          throw new ModelGatewayError(
            MODEL_ERROR_CODES.MODEL_REQUEST_TIMEOUT,
            "The model provider request timed out.",
            { provider: GEMINI_PROVIDER, retryable: true },
          );
        }

        throw new ModelGatewayError(
          MODEL_ERROR_CODES.MODEL_CANCELLED,
          "The model provider request was cancelled.",
          { provider: GEMINI_PROVIDER, retryable: false },
        );
      }

      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
        "The model provider request failed.",
        {
          provider: GEMINI_PROVIDER,
          providerTransportErrorCategory:
            classifyGeminiTransportErrorCategory(error),
          retryable: true,
        },
      );
    }
  }
}

interface GeminiGenerateContentBody {
  systemInstruction?: {
    parts: [{ text: string }];
  };
  contents: GeminiContent[];
  tools?: readonly [
    {
      functionDeclarations: readonly {
        name: string;
        description?: string;
        parameters: unknown;
      }[];
    },
  ];
  generationConfig?: {
    maxOutputTokens?: number;
    responseMimeType?: string;
    /** OpenAPI subset only — do not use for full JSON Schema (Builder proposal). */
    responseSchema?: unknown;
    /** Full JSON Schema for structured outputs (mutually exclusive with responseSchema). */
    responseJsonSchema?: unknown;
  };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

type GeminiPart =
  | { text: string }
  | {
      functionCall: { name: string; args: Record<string, unknown> };
    }
  | {
      functionResponse: {
        name: string;
        response: Record<string, unknown>;
      };
    };

interface GeminiGenerateContentResponse {
  readonly responseId?: string;
  readonly modelVersion?: string;
  readonly candidates?: readonly GeminiCandidate[];
  readonly usageMetadata?: GeminiUsageMetadata;
  readonly error?: GeminiErrorBody;
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiPart[];
  };
  finishReason?: string;
}

interface GeminiUsageMetadata {
  readonly promptTokenCount?: number;
  readonly cachedContentTokenCount?: number;
  readonly candidatesTokenCount?: number;
  readonly thoughtsTokenCount?: number;
  readonly toolUsePromptTokenCount?: number;
  readonly totalTokenCount?: number;
}

interface GeminiErrorBody {
  readonly code?: number;
  readonly message?: string;
  readonly status?: string;
}

function toGeminiGenerateContentBody(
  request: ResolvedProviderGenerateTextRequest,
): GeminiGenerateContentBody {
  const { systemContent, conversation } = splitSystemAndConversationMessages(
    request.messages,
  );
  const body: GeminiGenerateContentBody = {
    contents: conversation.map(toGeminiContent),
  };

  if (systemContent.length > 0) {
    body.systemInstruction = { parts: [{ text: systemContent }] };
  }

  if (
    request.maxOutputTokens !== undefined ||
    request.jsonSchema !== undefined
  ) {
    body.generationConfig = {
      ...(request.maxOutputTokens !== undefined
        ? { maxOutputTokens: request.maxOutputTokens }
        : {}),
      ...(request.jsonSchema !== undefined
        ? {
            responseMimeType: "application/json",
            responseJsonSchema: projectJsonSchemaForGeminiResponseJsonSchema(
              request.jsonSchema,
            ),
          }
        : {}),
    };
  }

  if (
    request.toolDefinitions !== undefined &&
    request.toolDefinitions.length > 0
  ) {
    body.tools = [
      {
        functionDeclarations: request.toolDefinitions.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        })),
      },
    ];
  }

  return body;
}

function toGeminiContent(message: ModelConversationMessage): GeminiContent {
  if (message.role === "tool") {
    let response: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(message.content);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        response = { result: parsed };
      } else {
        response = parsed as Record<string, unknown>;
      }
    } catch {
      response = { result: message.content };
    }

    return {
      role: "user",
      parts: [
        {
          functionResponse: {
            name: message.name,
            response,
          },
        },
      ],
    };
  }

  return {
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }],
  };
}

function normalizeGeminiResponse(
  request: ResolvedProviderGenerateTextRequest,
  payload: GeminiGenerateContentResponse,
): ProviderGenerateTextResult {
  const candidate = payload.candidates?.[0];
  if (candidate === undefined) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
      "The model provider returned no candidates.",
      { provider: GEMINI_PROVIDER, retryable: false },
    );
  }

  const toolCalls = normalizeGeminiToolCalls(candidate.content?.parts);
  const text = normalizeOptionalOutputText(candidate.content?.parts);
  const finish = normalizeGeminiFinishReason(candidate.finishReason);

  if (
    toolCalls.length === 0 &&
    (text === undefined || text.length === 0) &&
    finish.reason !== "blocked"
  ) {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
      "The model provider returned no usable output.",
      { provider: GEMINI_PROVIDER, retryable: false },
    );
  }

  const reportedModel = sanitizeProviderModelId(payload.modelVersion);

  return {
    text,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    usage: normalizeGeminiGenerateContentUsage(payload.usageMetadata),
    finishReason:
      toolCalls.length > 0 && finish.reason === "stop"
        ? "tool_call"
        : finish.reason,
    providerFinishReason: finish.raw,
    providerRequestId: sanitizeProviderRequestId(payload.responseId),
    invocation: buildProviderInvocationMetadata(request.model, reportedModel),
  };
}

function normalizeOptionalOutputText(
  parts: GeminiPart[] | undefined,
): string | undefined {
  const text = (parts ?? [])
    .filter((part): part is { text: string } => "text" in part)
    .map((part) => part.text)
    .join("")
    .trim();

  return text.length > 0 ? text : undefined;
}

function normalizeGeminiToolCalls(
  parts: GeminiPart[] | undefined,
): readonly ModelToolCall[] {
  const calls: ModelToolCall[] = [];

  for (const part of parts ?? []) {
    if (!("functionCall" in part)) {
      continue;
    }

    const args = part.functionCall.args;
    if (!isCanonicalJsonValue(args)) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider returned invalid tool arguments.",
        { provider: GEMINI_PROVIDER, retryable: false },
      );
    }

    calls.push({
      id: `${part.functionCall.name}-${calls.length + 1}`,
      name: part.functionCall.name,
      arguments: args,
    });
  }

  return calls;
}

function normalizeGeminiFinishReason(finishReason: string | undefined): {
  readonly reason: ModelFinishReason;
  readonly raw: string | undefined;
} {
  switch (finishReason) {
    case "STOP":
      return { reason: "stop", raw: finishReason };
    case "MAX_TOKENS":
      return { reason: "length", raw: finishReason };
    case "SAFETY":
    case "RECITATION":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
    case "SPII":
    case "LANGUAGE":
      return { reason: "blocked", raw: finishReason };
    case "UNEXPECTED_TOOL_CALL":
      return { reason: "tool_call", raw: finishReason };
    case "MALFORMED_FUNCTION_CALL":
    case "OTHER":
      return { reason: "other", raw: finishReason };
    default:
      return { reason: "other", raw: finishReason };
  }
}

function geminiHttpErrorMetadata(
  status: number,
  payload: GeminiGenerateContentResponse,
): Pick<
  ModelGatewayErrorOptions,
  "provider" | "providerStatusCode" | "providerErrorType"
> {
  const statusName = payload.error?.status;
  return {
    provider: GEMINI_PROVIDER,
    providerStatusCode: status,
    ...(typeof statusName === "string" &&
    statusName.length > 0 &&
    statusName.length <= 128
      ? { providerErrorType: statusName }
      : {}),
  };
}

async function parseGeminiGenerateContentResponse(
  response: Response,
): Promise<GeminiGenerateContentResponse> {
  const status = response.status;
  let rawText: string;
  try {
    rawText = await response.text();
  } catch {
    throw new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
      "The model provider request failed.",
      {
        ...geminiHttpErrorMetadata(status, {}),
        providerTransportErrorCategory: "response_body_read_failed",
        retryable: true,
      },
    );
  }

  let payload: GeminiGenerateContentResponse = {};
  if (rawText.trim().length > 0) {
    try {
      payload = JSON.parse(rawText) as GeminiGenerateContentResponse;
    } catch {
      if (!response.ok) {
        throw mapGeminiHttpError(status, {});
      }

      throw new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider returned an invalid response.",
        {
          ...geminiHttpErrorMetadata(status, {}),
          providerTransportErrorCategory: "response_body_parse_failed",
          retryable: false,
        },
      );
    }
  }

  if (!response.ok) {
    throw mapGeminiHttpError(status, payload);
  }

  return payload;
}

function classifyGeminiTransportErrorCategory(error: unknown): string {
  if (error instanceof Error) {
    const combined = `${error.name} ${error.message}`.toLowerCase();
    if (
      combined.includes("econnrefused") ||
      combined.includes("enotfound") ||
      combined.includes("network") ||
      combined.includes("certificate") ||
      combined.includes("tls") ||
      combined.includes("fetch failed")
    ) {
      return "connection_failed";
    }
  }

  return "connection_failed";
}

function mapGeminiHttpError(
  status: number,
  payload: GeminiGenerateContentResponse,
): ModelGatewayError {
  const message =
    payload.error?.message ?? "The model provider returned an error.";
  const statusName = payload.error?.status;
  const meta = geminiHttpErrorMetadata(status, payload);

  if (status === 400) {
    if (statusName === "INVALID_ARGUMENT") {
      return new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_INVALID_REQUEST,
        "The model provider rejected the request.",
        {
          ...meta,
          retryable: false,
        },
      );
    }

    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_INVALID_REQUEST,
      message,
      {
        ...meta,
        retryable: false,
      },
    );
  }

  if (status === 401 || status === 403) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_AUTHENTICATION_ERROR,
      "The model provider rejected the request credentials.",
      {
        ...meta,
        retryable: false,
      },
    );
  }

  if (status === 404) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_NOT_FOUND,
      "The configured model was not found at the provider.",
      {
        ...meta,
        retryable: false,
      },
    );
  }

  if (status === 429) {
    const quotaExhausted =
      statusName === "RESOURCE_EXHAUSTED" &&
      message.toLowerCase().includes("quota");
    return new ModelGatewayError(
      quotaExhausted
        ? MODEL_ERROR_CODES.MODEL_QUOTA_EXHAUSTED
        : MODEL_ERROR_CODES.MODEL_RATE_LIMITED,
      quotaExhausted
        ? "The model provider quota is exhausted."
        : "The model provider rate-limited the request.",
      {
        ...meta,
        retryable: !quotaExhausted,
      },
    );
  }

  if (
    statusName === "SAFETY" ||
    message.toLowerCase().includes("blocked") ||
    message.toLowerCase().includes("safety")
  ) {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_CONTENT_BLOCKED,
      "The model provider blocked the request or response.",
      {
        ...meta,
        retryable: false,
      },
    );
  }

  if (status === 503 || statusName === "UNAVAILABLE") {
    return new ModelGatewayError(
      MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
      "The model provider is temporarily unavailable.",
      {
        ...meta,
        retryable: true,
      },
    );
  }

  return new ModelGatewayError(
    MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
    message,
    {
      ...meta,
      retryable: status >= 500,
    },
  );
}

class FetchAbortError extends Error {
  readonly reason: "caller" | "timeout";

  constructor(reason: "caller" | "timeout") {
    super(
      reason === "timeout"
        ? "The model provider request timed out."
        : "The model provider request was cancelled.",
    );
    this.name = "FetchAbortError";
    this.reason = reason;
  }
}

async function fetchWithSignal(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeout: number | undefined,
): Promise<{ readonly response: Response; readonly abortReason?: never }> {
  const controller = new AbortController();
  if (signal?.aborted === true) {
    throw new FetchAbortError("caller");
  }

  let abortReason: "caller" | "timeout" | undefined;
  const onAbort = () => {
    abortReason = "caller";
    controller.abort();
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  if (timeout !== undefined) {
    timeoutId = setTimeout(() => {
      abortReason = "timeout";
      controller.abort();
    }, timeout);
  }

  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
    return { response };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new FetchAbortError(abortReason ?? "caller");
    }
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

function isAbortLikeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      error.message.toLowerCase().includes("aborted"))
  );
}

interface GeminiStreamAdapterConfig {
  readonly apiKey: string;
  readonly baseURL: string;
  readonly fetchImpl: typeof fetch;
  readonly timeout: number | undefined;
}

async function* iterateGeminiCompletionStream(
  config: GeminiStreamAdapterConfig,
  request: ResolvedProviderGenerateTextRequest,
): AsyncGenerator<ModelStreamEvent> {
  const session = new ModelStreamSession();
  let yielded = false;
  const body = toGeminiGenerateContentBody(request);
  const requestBody = JSON.stringify(body);
  const url = `${config.baseURL}/models/${encodeURIComponent(request.model)}:streamGenerateContent?alt=sse`;

  try {
    const { response } = await fetchWithSignal(
      config.fetchImpl,
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...geminiApiKeyHeaders(config.apiKey),
        },
        body: requestBody,
      },
      request.signal,
      config.timeout,
    );

    if (!response.ok) {
      throw await mapGeminiHttpErrorResponse(response);
    }

    const reader = response.body?.getReader();
    if (reader === undefined) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider returned no stream body.",
        { provider: GEMINI_PROVIDER, retryable: false },
      );
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let cumulativeText = "";
    let providerRequestId: string | undefined;
    let finishReason: ModelFinishReason = "stop";
    const toolIndexes = new Map<string, number>();
    let nextToolIndex = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const segments = buffer.split(/\r?\n\r?\n/);
      buffer = segments.pop() ?? "";

      for (const segment of segments) {
        const dataLine = segment
          .split(/\r?\n/)
          .find((line) => line.startsWith("data:"));
        if (dataLine === undefined) {
          continue;
        }
        const payloadRaw = dataLine.slice("data:".length).trim();
        if (payloadRaw.length === 0) {
          continue;
        }

        let payload: GeminiGenerateContentResponse;
        try {
          payload = JSON.parse(payloadRaw) as GeminiGenerateContentResponse;
        } catch {
          throw new ModelGatewayError(
            MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
            "The model provider returned a malformed stream chunk.",
            { provider: GEMINI_PROVIDER, retryable: false },
          );
        }

        yielded = true;
        providerRequestId =
          sanitizeProviderRequestId(payload.responseId) ?? providerRequestId;

        const candidate = payload.candidates?.[0];
        if (candidate?.finishReason !== undefined) {
          finishReason = normalizeGeminiFinishReason(
            candidate.finishReason,
          ).reason;
        }

        for (const part of candidate?.content?.parts ?? []) {
          if ("text" in part) {
            const text = part.text;
            let delta = text;
            if (text.startsWith(cumulativeText)) {
              delta = text.slice(cumulativeText.length);
              cumulativeText = text;
            } else if (text.length > 0) {
              cumulativeText += text;
            }
            if (delta.length > 0) {
              yield session.textDelta(delta);
            }
          } else if ("functionCall" in part) {
            const call = part.functionCall;
            let toolIndex = toolIndexes.get(call.name);
            if (toolIndex === undefined) {
              toolIndex = nextToolIndex;
              nextToolIndex += 1;
              toolIndexes.set(call.name, toolIndex);
              yield session.toolCallStart(
                toolIndex,
                `${call.name}_${String(toolIndex)}`,
                call.name,
              );
            }
            const argsJson = JSON.stringify(call.args ?? {});
            yield session.toolCallArgumentsDelta(toolIndex, argsJson);
            if (isCanonicalJsonValue(call.args)) {
              yield session.toolCallComplete(toolIndex, call.args);
            }
          }
        }

        const usage = normalizeGeminiGenerateContentUsage(
          payload.usageMetadata,
        );
        if (usage !== undefined && usage.incomplete !== true) {
          yield session.usageFinal(
            toModelStreamUsage(usage),
            INFERENCE_MODEL_INVOCATION_SOURCES[0],
            providerRequestId,
          );
        }
      }
    }

    if (!yielded) {
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.INVALID_MODEL_RESPONSE,
        "The model provider returned no stream events.",
        { provider: GEMINI_PROVIDER, retryable: false },
      );
    }

    const toolCount = nextToolIndex;
    if (toolCount > 0 && finishReason === "stop") {
      finishReason = "tool_call";
    }
    yield session.completed(finishReason, providerRequestId);
  } catch (error) {
    if (!yielded) {
      if (error instanceof ModelGatewayError) {
        throw error;
      }
      if (error instanceof FetchAbortError) {
        if (error.reason === "timeout") {
          throw new ModelGatewayError(
            MODEL_ERROR_CODES.MODEL_REQUEST_TIMEOUT,
            "The model provider request timed out.",
            { provider: GEMINI_PROVIDER, retryable: true },
          );
        }
        throw new ModelGatewayError(
          MODEL_ERROR_CODES.MODEL_CANCELLED,
          "The model provider request was cancelled.",
          { provider: GEMINI_PROVIDER, retryable: false },
        );
      }
      throw new ModelGatewayError(
        MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
        "The model provider request failed.",
        {
          provider: GEMINI_PROVIDER,
          providerTransportErrorCategory:
            classifyGeminiTransportErrorCategory(error),
          retryable: true,
        },
      );
    }
    yield session.failed(
      error instanceof ModelGatewayError
        ? error
        : new ModelGatewayError(
            MODEL_ERROR_CODES.MODEL_PROVIDER_ERROR,
            "The model provider request failed.",
            { provider: GEMINI_PROVIDER, retryable: false },
          ),
    );
  }
}

async function mapGeminiHttpErrorResponse(
  response: Response,
): Promise<ModelGatewayError> {
  let payload: GeminiGenerateContentResponse = {};
  try {
    payload = (await response.json()) as GeminiGenerateContentResponse;
  } catch {
    payload = {};
  }
  return mapGeminiHttpError(response.status, payload);
}
