import http from "node:http";

import { resolveM20_6BuilderFakeProposal } from "./m20-6-builder-scenario-responses.js";

export interface FakeOpenAIResponsesServer {
  readonly origin: string;
  readonly requests: FakeOpenAIRequest[];
  close(): Promise<void>;
  waitForAbort(): Promise<void>;
}

export interface FakeOpenAIRequest {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

const BUDGET_WORKER_SLOW_MODEL = "gpt-budget-slow";
const BUDGET_WORKER_SLOW_DELAY_MS = 2_500;

/** Usage shape required by LiteLLM proxy Responses stream pydantic models. */
const LITELLM_COMPATIBLE_RESPONSE_USAGE = {
  input_tokens: 120,
  output_tokens: 15,
  total_tokens: 135,
  input_tokens_details: {
    cached_tokens: 8,
    cache_write_tokens: 0,
  },
  output_tokens_details: {
    reasoning_tokens: 0,
  },
} as const;

/** Extra fields so self-hosted LiteLLM proxy passthrough can parse upstream /v1/responses. */
function withLiteLlmProxyResponsesWire<T extends Record<string, unknown>>(
  body: T,
): T & Record<string, unknown> {
  return {
    incomplete_details: null,
    instructions: null,
    metadata: {},
    parallel_tool_calls: true,
    temperature: 1,
    tool_choice: "auto",
    tools: [],
    top_p: 1,
    max_output_tokens: null,
    previous_response_id: null,
    reasoning: { effort: null, summary: null },
    store: true,
    truncation: "disabled",
    user: null,
    text: { format: { type: "text" } },
    ...body,
  };
}

function extractRequestModel(body: unknown): string | undefined {
  if (body === null || typeof body !== "object" || !("model" in body)) {
    return undefined;
  }
  const model = (body as { model?: string }).model;
  return typeof model === "string" ? model : undefined;
}

export async function startFakeOpenAIResponsesServer(): Promise<FakeOpenAIResponsesServer> {
  const requests: FakeOpenAIRequest[] = [];
  let abortWaiter: (() => void) | undefined;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: unknown = raw;
      try {
        body = raw.length === 0 ? {} : (JSON.parse(raw) as unknown);
      } catch {
        body = raw;
      }

      const url = req.url ?? "/";

      const run = (): void => {
        requests.push({
          method: req.method ?? "GET",
          url,
          body,
        });

        if (
          req.method === "GET" &&
          (url === "/models" ||
            url.startsWith("/models?") ||
            url === "/v1/models" ||
            url.startsWith("/v1/models?"))
        ) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              object: "list",
              data: [
                { id: "gpt-stabilization-a", object: "model" },
                { id: "gpt-stabilization-ok", object: "model" },
                { id: "gpt-stabilization-retry", object: "model" },
                { id: "gpt-stab-agent", object: "model" },
                { id: "gpt-d-1", object: "model" },
                { id: "gpt-d-2", object: "model" },
                { id: "gpt-4o", object: "model" },
                { id: "gpt-4o-mini", object: "model" },
              ],
            }),
          );
          return;
        }

        const record =
          body !== null && typeof body === "object"
            ? (body as Record<string, unknown>)
            : {};
        const requestedModel =
          typeof record.model === "string" ? record.model : undefined;
        if (requestedModel === "gpt-routing-retry-429") {
          res.writeHead(429, {
            "content-type": "application/json",
            "retry-after": "1",
          });
          res.end(
            JSON.stringify({
              error: {
                message: "rate limited",
                type: "rate_limit_error",
                code: "rate_limit_exceeded",
              },
            }),
          );
          return;
        }
        if (requestedModel === "gpt-routing-response-a") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_a",
              object: "response",
              status: "completed",
              model: requestedModel,
              output_text: "cached-response-a",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "cached-response-a",
                    },
                  ],
                },
              ],
              usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
            }),
          );
          return;
        }
        if (requestedModel === "gpt-routing-response-b") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_b",
              object: "response",
              status: "completed",
              model: requestedModel,
              output_text: "cached-response-b",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "cached-response-b",
                    },
                  ],
                },
              ],
              usage: { input_tokens: 12, output_tokens: 6, total_tokens: 18 },
            }),
          );
          return;
        }

        if (url.includes("/chat/completions")) {
          writeChatCompletionResponse(body, res);
          return;
        }

        const streamRequested =
          body !== null &&
          typeof body === "object" &&
          (body as Record<string, unknown>).stream === true;
        if (streamRequested) {
          req.on("aborted", () => {
            abortWaiter?.();
          });
          writeResponsesApiStream(body, res, req);
          return;
        }

        const prompt = extractPrompt(body);
        if (prompt === "hang") {
          req.on("aborted", () => {
            abortWaiter?.();
          });
          return;
        }

        if (prompt === "auth-fail") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: {
                message: "invalid api key",
                type: "invalid_request_error",
              },
            }),
          );
          return;
        }

        if (prompt === "rate-limit") {
          res.writeHead(429, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: { message: "rate limited", type: "rate_limit_error" },
            }),
          );
          return;
        }

        if (prompt === "empty") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_empty",
              object: "response",
              status: "completed",
              output: [],
              output_text: "",
            }),
          );
          return;
        }

        if (prompt === "responses-provenance-no-model") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_no_model",
              object: "response",
              status: "completed",
              output_text: "text without model field",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "text without model field",
                    },
                  ],
                },
              ],
              usage: {
                input_tokens: 10,
                output_tokens: 5,
                total_tokens: 15,
              },
            }),
          );
          return;
        }

        if (prompt === "responses-provenance-no-usage") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_no_usage",
              object: "response",
              status: "completed",
              model: "gpt-reported-alias",
              output_text: "text without usage",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "text without usage",
                    },
                  ],
                },
              ],
            }),
          );
          return;
        }

        if (prompt === "responses-provenance-high-usage") {
          const reportedModel = extractRequestModel(body) ?? "gpt-high-usage";
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_high_usage",
              object: "response",
              status: "completed",
              model: reportedModel,
              output_text: "high usage text",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "high usage text",
                    },
                  ],
                },
              ],
              usage: {
                input_tokens: 500_000,
                output_tokens: 500_000,
                total_tokens: 1_000_000,
              },
            }),
          );
          return;
        }

        if (prompt === "responses-provenance-zero-usage") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_zero_usage",
              object: "response",
              status: "completed",
              model: "gpt-reported-zero",
              output_text: "zero usage ok",
              usage: {
                input_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
                input_tokens_details: { cached_tokens: 0 },
              },
            }),
          );
          return;
        }

        if (prompt === "responses-provenance-no-cached") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "resp_no_cached",
              object: "response",
              status: "completed",
              model: "gpt-reported-uncached",
              output_text: "uncached usage",
              usage: {
                input_tokens: 50,
                output_tokens: 10,
                total_tokens: 60,
              },
            }),
          );
          return;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify(
            withLiteLlmProxyResponsesWire({
              id: "resp_ok",
              object: "response",
              created_at: Math.floor(Date.now() / 1000),
              error: null,
              status: "completed",
              model: "gpt-5.1-2026-01-15",
              output_text: "normalized text from fake openai",
              output: [
                {
                  id: "msg_ok",
                  type: "message",
                  role: "assistant",
                  status: "completed",
                  content: [
                    {
                      type: "output_text",
                      text: "normalized text from fake openai",
                      annotations: [],
                    },
                  ],
                },
              ],
              usage: LITELLM_COMPATIBLE_RESPONSE_USAGE,
            }),
          ),
        );
      };
      const slowModel = extractRequestModel(body);
      if (slowModel === BUDGET_WORKER_SLOW_MODEL) {
        setTimeout(run, BUDGET_WORKER_SLOW_DELAY_MS);
      } else {
        run();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });

  const address = server.address();
  if (typeof address !== "object" || address === null) {
    throw new Error("Failed to bind fake OpenAI server.");
  }

  return {
    origin: `http://127.0.0.1:${String(address.port)}/v1`,
    requests,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
    waitForAbort() {
      return new Promise((resolve) => {
        abortWaiter = resolve;
      });
    },
  };
}

function writeChatCompletionChatError(
  userText: string,
  res: http.ServerResponse,
): boolean {
  const scenarios: Record<
    string,
    { status: number; type: string; code?: string; param?: string }
  > = {
    "openai-error-400": {
      status: 400,
      type: "invalid_request_error",
      code: "invalid_json_schema",
      param: "response_format",
    },
    "openai-error-400-unsupported-parameter": {
      status: 400,
      type: "invalid_request_error",
      code: "unsupported_parameter",
      param: "max_tokens",
    },
    "openai-error-401": {
      status: 401,
      type: "invalid_request_error",
      code: "invalid_api_key",
    },
    "openai-error-403": {
      status: 403,
      type: "permission_error",
      code: "insufficient_quota",
    },
    "openai-error-429": {
      status: 429,
      type: "rate_limit_error",
      code: "rate_limit_exceeded",
    },
    "openai-error-500": {
      status: 500,
      type: "server_error",
      code: "internal_error",
    },
  };

  const ordered = Object.entries(scenarios).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [marker, scenario] of ordered) {
    if (!userText.includes(marker)) {
      continue;
    }

    res.writeHead(scenario.status, {
      "content-type": "application/json",
      "x-request-id": "req_fake_openai_error",
      ...(scenario.status === 429 ? { "retry-after": "2" } : {}),
    });
    res.end(
      JSON.stringify({
        error: {
          message: "synthetic provider error",
          type: scenario.type,
          code: scenario.code,
          param: scenario.param,
        },
      }),
    );
    return true;
  }

  return false;
}

function writeChatCompletionResponse(
  body: unknown,
  res: http.ServerResponse,
): void {
  const record =
    body !== null && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
  if (record.stream === true) {
    writeChatCompletionSse(body, res);
    return;
  }

  const requestedModel =
    typeof record.model === "string" ? record.model : undefined;
  if (requestedModel === "gpt-routing-retry-429") {
    res.writeHead(429, {
      "content-type": "application/json",
      "retry-after": "1",
    });
    res.end(
      JSON.stringify({
        error: {
          message: "rate limited",
          type: "rate_limit_error",
          code: "rate_limit_exceeded",
        },
      }),
    );
    return;
  }
  if (requestedModel === "gpt-routing-response-a") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "chat_a",
        object: "chat.completion",
        model: requestedModel,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: "cached-response-a" },
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15,
        },
      }),
    );
    return;
  }
  if (requestedModel === "gpt-routing-response-b") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "chat_b",
        object: "chat.completion",
        model: requestedModel,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: "cached-response-b" },
          },
        ],
        usage: {
          prompt_tokens: 12,
          completion_tokens: 6,
          total_tokens: 18,
        },
      }),
    );
    return;
  }

  const userText = extractChatUserText(body);
  if (writeChatCompletionChatError(userText, res)) {
    return;
  }
  const tools = record.tools;
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const scenario = extractChatScenario(body);
  let usage: Record<string, unknown> = {
    prompt_tokens: 120,
    completion_tokens: 15,
    total_tokens: 135,
    prompt_tokens_details: { cached_tokens: 8 },
  };
  let reportedModel = "gpt-4o-mini-2026-01-15";

  if (userText.includes("chat-provenance-no-model")) {
    reportedModel = "";
  }
  if (userText.includes("chat-provenance-no-usage")) {
    usage = {};
  }
  if (
    userText.includes("chat-provenance-high-usage") ||
    userText.includes("responses-provenance-high-usage")
  ) {
    usage = {
      prompt_tokens: 500_000,
      completion_tokens: 500_000,
      total_tokens: 1_000_000,
    };
    if (typeof record.model === "string" && record.model.length > 0) {
      reportedModel = record.model;
    }
  }
  if (userText.includes("chat-provenance-zero-usage")) {
    usage = {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      prompt_tokens_details: { cached_tokens: 0 },
    };
    reportedModel = "gpt-reported-zero-chat";
  }
  if (userText.includes("chat-provenance-no-cached")) {
    usage = {
      prompt_tokens: 40,
      completion_tokens: 12,
      total_tokens: 52,
    };
    reportedModel = "gpt-reported-uncached-chat";
  }
  if (userText.includes("chat-provenance-actual-model")) {
    reportedModel = "gpt-4o-mini-actual-snapshot-2026";
  }

  const messages = record.messages;
  const hasToolResults =
    Array.isArray(messages) &&
    messages.some(
      (message) =>
        message !== null &&
        typeof message === "object" &&
        (message as Record<string, unknown>).role === "tool",
    );

  if (hasTools && !hasToolResults) {
    const toolName =
      scenario === "declarative-unauthorized" ? "blocked" : "echo";
    const argumentsJson =
      toolName === "echo"
        ? JSON.stringify({ value: "declarative-tool-input" })
        : JSON.stringify({ value: "blocked" });

    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "chat_tool",
        object: "chat.completion",
        model: reportedModel,
        choices: [
          {
            index: 0,
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_declarative_1",
                  type: "function",
                  function: { name: toolName, arguments: argumentsJson },
                },
              ],
            },
          },
        ],
        usage,
      }),
    );
    return;
  }

  const m20BuilderProposal = resolveM20_6BuilderFakeProposal(userText);
  if (m20BuilderProposal !== undefined) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "chat_m20_6_builder",
        object: "chat.completion",
        model: reportedModel,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify(m20BuilderProposal),
            },
          },
        ],
        usage,
      }),
    );
    return;
  }

  if (userText.includes("builder-m20-json-schema")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "chat_m20_schema_probe",
        object: "chat.completion",
        model: reportedModel,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({
                schemaVersion: "1",
                workflowRegistry: { key: "k", name: "n" },
                agents: [],
                workflow: { nodes: [], edges: [] },
                assumptions: [],
                unresolvedRequirements: [],
              }),
            },
          },
        ],
        usage,
      }),
    );
    return;
  }

  let answer =
    scenario === "declarative-tool-flow"
      ? "declarative-after-tool"
      : "declarative-ok";
  if (userText.includes("declarative-knowledge-probe")) {
    answer = userText.includes(DECLARATIVE_KNOWLEDGE_PROBE_MARKER)
      ? "declarative-knowledge-ok"
      : "declarative-knowledge-miss";
  }

  res.writeHead(200, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      id: "chat_json",
      object: "chat.completion",
      model: reportedModel.length > 0 ? reportedModel : undefined,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({ answer }),
          },
        },
      ],
      usage,
    }),
  );
}

const DECLARATIVE_KNOWLEDGE_PROBE_MARKER = "OSVA_DECLARATIVE_KB_PROBE_MARKER";

function extractChatUserText(body: unknown): string {
  if (body === null || typeof body !== "object") {
    return "";
  }
  const record = body as Record<string, unknown>;
  const messages = record.messages;
  if (!Array.isArray(messages)) {
    return "";
  }
  const parts: string[] = [];
  for (const message of messages) {
    if (message === null || typeof message !== "object") {
      continue;
    }
    const role = (message as Record<string, unknown>).role;
    const content = (message as Record<string, unknown>).content;
    if (role === "user" && typeof content === "string") {
      parts.push(content);
    }
  }
  return parts.join("\n");
}

function extractChatScenario(body: unknown): string {
  if (body === null || typeof body !== "object") {
    return "";
  }

  const record = body as Record<string, unknown>;
  const messages = record.messages;
  if (!Array.isArray(messages)) {
    return "";
  }

  for (const message of messages) {
    if (message === null || typeof message !== "object") {
      continue;
    }
    const content = (message as Record<string, unknown>).content;
    if (typeof content !== "string") {
      continue;
    }
    if (content.includes("declarative-unauthorized")) {
      return "declarative-unauthorized";
    }
    if (content.includes("declarative-tool-flow")) {
      return "declarative-tool-flow";
    }
  }

  return "";
}

function writeChatCompletionSse(body: unknown, res: http.ServerResponse): void {
  const userText = extractChatUserText(body);
  if (writeChatCompletionChatError(userText, res)) {
    return;
  }

  if (userText.includes("stream-mid-fail")) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(
      `data: ${JSON.stringify({
        id: "chat_stream",
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta: { content: "partial " } }],
      })}\n\n`,
    );
    res.destroy();
    return;
  }

  if (extractChatScenario(body) === "declarative-tool-flow") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    const chunks: Array<Record<string, unknown>> = [
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call_declarative_1",
                  function: { name: "echo", arguments: "" },
                },
              ],
            },
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [{ index: 0, function: { arguments: '{"value":"' } }],
            },
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: 0, function: { arguments: "declarative-tool-input" } },
              ],
            },
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [{ index: 0, function: { arguments: '"}' } }],
            },
          },
        ],
      },
      {
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 15,
          total_tokens: 135,
          prompt_tokens_details: { cached_tokens: 8 },
        },
      },
    ];
    for (const chunk of chunks) {
      res.write(
        `data: ${JSON.stringify({
          id: "chat_stream",
          object: "chat.completion.chunk",
          ...chunk,
        })}\n\n`,
      );
    }
    res.write("data: [DONE]\n\n");
    res.end();
    return;
  }

  const text =
    userText.includes("declarative-ok") || userText.length === 0
      ? "declarative-ok"
      : "normalized text from fake openai";
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });

  const parts = [
    text.slice(0, Math.ceil(text.length / 2)),
    text.slice(Math.ceil(text.length / 2)),
  ].filter((chunk) => chunk.length > 0);
  for (const chunk of parts) {
    res.write(
      `data: ${JSON.stringify({
        id: "chat_stream",
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta: { content: chunk } }],
      })}\n\n`,
    );
  }

  res.write(
    `data: ${JSON.stringify({
      id: "chat_stream",
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: {
        prompt_tokens: 120,
        completion_tokens: 15,
        total_tokens: 135,
        prompt_tokens_details: { cached_tokens: 8 },
      },
    })}\n\n`,
  );
  res.write("data: [DONE]\n\n");
  res.end();
}

function writeResponsesApiStream(
  body: unknown,
  res: http.ServerResponse,
  req: http.IncomingMessage,
): void {
  const prompt = extractPrompt(body);
  if (prompt === "auth-fail") {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: { message: "invalid api key", type: "invalid_request_error" },
      }),
    );
    return;
  }

  if (prompt === "stream-mid-fail") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(
      `data: ${JSON.stringify({
        type: "response.output_text.delta",
        item_id: "msg_stream_mid_fail",
        delta: "partial ",
        output_index: 0,
        content_index: 0,
      })}\n\n`,
    );
    res.destroy();
    return;
  }

  if (prompt === "stream-cancel") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(
      `data: ${JSON.stringify({
        type: "response.output_text.delta",
        item_id: "msg_stream_cancel",
        delta: "partial-",
        output_index: 0,
        content_index: 0,
      })}\n\n`,
    );
    req.on("aborted", () => {
      if (!res.writableEnded) {
        res.destroy();
      }
    });
    return;
  }

  if (prompt === "declarative-tool-flow") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    const emit = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    emit({ type: "response.created", response: { id: "resp_tool_stream" } });
    emit({
      type: "response.output_item.added",
      output_index: 0,
      item: {
        type: "function_call",
        id: "fc_1",
        call_id: "call_declarative_1",
        name: "echo",
      },
    });
    emit({
      type: "response.function_call_arguments.delta",
      output_index: 0,
      delta: '{"value":"',
    });
    emit({
      type: "response.function_call_arguments.delta",
      output_index: 0,
      delta: "declarative-tool-input",
    });
    emit({
      type: "response.function_call_arguments.delta",
      output_index: 0,
      delta: '"}',
    });
    emit({
      type: "response.completed",
      response: {
        id: "resp_tool_stream",
        status: "completed",
        model: "gpt-5.1-2026-01-15",
        usage: LITELLM_COMPATIBLE_RESPONSE_USAGE,
      },
    });
    res.end();
    return;
  }

  const text = "normalized text from fake openai";
  const messageItemId = "msg_stream";
  const requestedModel = extractRequestModel(body) ?? "gpt-5.1-2026-01-15";
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });

  const emit = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  emit({
    type: "response.created",
    response: withLiteLlmProxyResponsesWire({
      id: "resp_stream",
      object: "response",
      created_at: Math.floor(Date.now() / 1000),
      error: null,
      status: "in_progress",
      model: requestedModel,
      output: [],
      output_text: "",
      usage: null,
    }),
  });
  emit({
    type: "response.output_item.added",
    output_index: 0,
    item: {
      id: messageItemId,
      type: "message",
      role: "assistant",
      status: "in_progress",
    },
  });
  emit({
    type: "response.output_text.delta",
    item_id: messageItemId,
    delta: text.slice(0, 12),
    output_index: 0,
    content_index: 0,
  });
  emit({
    type: "response.output_text.delta",
    item_id: messageItemId,
    delta: text.slice(12),
    output_index: 0,
    content_index: 0,
  });
  emit({
    type: "response.completed",
    response: withLiteLlmProxyResponsesWire({
      id: "resp_stream",
      object: "response",
      created_at: Math.floor(Date.now() / 1000),
      error: null,
      status: "completed",
      model: requestedModel,
      output_text: text,
      output: [
        {
          id: "msg_stream",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [
            {
              type: "output_text",
              text,
              annotations: [],
            },
          ],
        },
      ],
      usage: LITELLM_COMPATIBLE_RESPONSE_USAGE,
    }),
  });
  res.end();
}

function extractPrompt(body: unknown): string {
  if (body === null || typeof body !== "object") {
    return "";
  }

  const record = body as Record<string, unknown>;
  if (typeof record.input === "string") {
    return record.input;
  }

  if (!Array.isArray(record.input)) {
    return "";
  }

  for (const item of record.input) {
    if (item === null || typeof item !== "object") {
      continue;
    }

    const message = item as Record<string, unknown>;
    if (typeof message.content === "string") {
      return message.content;
    }
  }

  return "";
}
