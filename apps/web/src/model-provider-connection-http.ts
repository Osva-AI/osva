import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  ModelProviderConnectionId,
  ModelProviderConnectionVersionId,
} from "@osva-ai/contracts";
import {
  createModelProviderConnectionRequestSchema,
  createModelProviderConnectionVersionRequestSchema,
  modelProviderConnectionListResourceSchema,
  modelProviderConnectionResourceSchema,
  modelResourceDependencyReportSchema,
  modelProviderConnectionTestRequestSchema,
  modelProviderConnectionTestResourceSchema,
  modelProviderConnectionVersionListResourceSchema,
  modelProviderConnectionVersionResourceSchema,
  providerModelCatalogSchema,
  updateModelProviderConnectionRequestSchema,
} from "@osva-ai/contracts/schemas";
import {
  ProviderModelDiscoveryError,
  type ModelProviderConnectionResolver,
} from "@osva/adapters-model-provider-connectivity";
import type {
  ModelProviderConnection,
  ModelProviderConnectionApplication,
  ModelProviderConnectionVersion,
} from "@osva/domain";
import {
  mapModelProviderConnectionVersionToResource,
  toPublicModelConnectivityVerificationDiagnostics,
} from "@osva/domain";

import {
  requireControlPlaneScope,
  requireControlPlaneWorkspaceId,
} from "./control-plane-http.js";
import { sendHttpError } from "./http-errors.js";
import { readJsonBody, sendJson } from "./json.js";
import { resolveRequestId } from "./security-request-context.js";

export async function handleModelProviderConnectionRegistryRequest(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  path: string,
  connections: ModelProviderConnectionApplication,
  discovery?: ModelProviderConnectionResolver,
): Promise<boolean> {
  const route = matchModelProviderConnectionRoute(path);
  if (route === undefined) {
    return false;
  }

  try {
    await dispatchModelProviderConnectionRoute(
      request,
      response,
      method,
      route,
      connections,
      discovery,
    );
  } catch (error) {
    if (error instanceof ProviderModelDiscoveryError) {
      sendDiscoveryError(response, error);
      return true;
    }
    sendHttpError(response, error);
  }

  return true;
}

type ModelProviderConnectionRoute =
  | { readonly kind: "collection" }
  | {
      readonly kind: "item";
      readonly connectionId: ModelProviderConnectionId;
    }
  | {
      readonly kind: "archive";
      readonly connectionId: ModelProviderConnectionId;
    }
  | {
      readonly kind: "restore";
      readonly connectionId: ModelProviderConnectionId;
    }
  | {
      readonly kind: "dependencies";
      readonly connectionId: ModelProviderConnectionId;
    }
  | {
      readonly kind: "versions";
      readonly connectionId: ModelProviderConnectionId;
    }
  | {
      readonly kind: "version";
      readonly connectionId: ModelProviderConnectionId;
      readonly connectionVersionId: ModelProviderConnectionVersionId;
    }
  | {
      readonly kind: "test";
      readonly connectionId: ModelProviderConnectionId;
      readonly connectionVersionId: ModelProviderConnectionVersionId;
    }
  | {
      readonly kind: "models";
      readonly connectionId: ModelProviderConnectionId;
      readonly connectionVersionId: ModelProviderConnectionVersionId;
    };

async function dispatchModelProviderConnectionRoute(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  route: ModelProviderConnectionRoute,
  connections: ModelProviderConnectionApplication,
  discovery: ModelProviderConnectionResolver | undefined,
): Promise<void> {
  const scope = requireControlPlaneScope();

  if (route.kind === "collection") {
    if (method === "GET") {
      const list =
        await connections.listModelProviderConnections.execute(scope);
      sendJson(response, 200, toConnectionListResource(list));
      return;
    }

    if (method === "POST") {
      const parsed = createModelProviderConnectionRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const created = await connections.createModelProviderConnection.execute(
        scope,
        {
          ...parsed.data,
          workspaceId: requireControlPlaneWorkspaceId(),
        },
      );
      sendJson(response, 201, toConnectionResource(created));
      return;
    }

    sendJson(
      response,
      405,
      { status: "method_not_allowed" },
      { allow: "GET, POST" },
    );
    return;
  }

  if (route.kind === "item") {
    if (method === "GET") {
      const connection = await connections.getModelProviderConnection.execute(
        scope,
        route.connectionId,
      );
      sendJson(response, 200, toConnectionResource(connection));
      return;
    }

    if (method === "PATCH") {
      const parsed = updateModelProviderConnectionRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const updated =
        await connections.updateModelProviderConnectionMetadata.execute(scope, {
          connectionId: route.connectionId,
          name: parsed.data.name,
        });
      sendJson(response, 200, toConnectionResource(updated));
      return;
    }

    if (method === "DELETE") {
      await connections.deleteModelProviderConnection.execute(
        scope,
        route.connectionId,
      );
      sendJson(response, 200, { status: "deleted" });
      return;
    }

    sendJson(
      response,
      405,
      { status: "method_not_allowed" },
      { allow: "GET, PATCH, DELETE" },
    );
    return;
  }

  if (
    route.kind === "archive" ||
    route.kind === "restore" ||
    route.kind === "dependencies"
  ) {
    if (route.kind === "dependencies") {
      if (method !== "GET") {
        sendJson(
          response,
          405,
          { status: "method_not_allowed" },
          { allow: "GET" },
        );
        return;
      }
      const report =
        await connections.inspectModelProviderConnectionDependencies.execute(
          scope,
          route.connectionId,
        );
      sendJson(
        response,
        200,
        modelResourceDependencyReportSchema.parse(report),
      );
      return;
    }

    if (method !== "POST") {
      sendJson(
        response,
        405,
        { status: "method_not_allowed" },
        { allow: "POST" },
      );
      return;
    }
    const connection =
      route.kind === "archive"
        ? await connections.archiveModelProviderConnection.execute(
            scope,
            route.connectionId,
          )
        : await connections.restoreModelProviderConnection.execute(
            scope,
            route.connectionId,
          );
    sendJson(response, 200, toConnectionResource(connection));
    return;
  }

  if (route.kind === "versions") {
    if (method === "GET") {
      const connection = await connections.getModelProviderConnection.execute(
        scope,
        route.connectionId,
      );
      const versions =
        await connections.listModelProviderConnectionVersions.execute(
          scope,
          route.connectionId,
        );
      const verificationViews =
        await connections.listModelProviderConnectionVersionVerifications.execute(
          scope,
          route.connectionId,
        );
      sendJson(
        response,
        200,
        toConnectionVersionListResource(
          connection,
          versions,
          verificationViews,
        ),
      );
      return;
    }

    if (method === "POST") {
      const parsed =
        createModelProviderConnectionVersionRequestSchema.safeParse(
          await readJsonBody(request),
        );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const connection = await connections.getModelProviderConnection.execute(
        scope,
        route.connectionId,
      );
      const created =
        await connections.appendModelProviderConnectionVersion.execute(scope, {
          connectionId: route.connectionId,
          endpoint: parsed.data.endpoint,
          credentialRef: parsed.data.credentialRef,
        });
      sendJson(response, 201, toConnectionVersionResource(connection, created));
      return;
    }

    sendJson(
      response,
      405,
      { status: "method_not_allowed" },
      { allow: "GET, POST" },
    );
    return;
  }

  if (route.kind === "models") {
    await listDiscoveredModels(
      request,
      response,
      method,
      route,
      connections,
      scope,
      discovery,
    );
    return;
  }

  if (route.kind === "test") {
    if (method !== "POST") {
      sendJson(
        response,
        405,
        { status: "method_not_allowed" },
        { allow: "POST" },
      );
      return;
    }

    const parsed = modelProviderConnectionTestRequestSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      sendJson(response, 400, { status: "invalid_request" });
      return;
    }

    const result = await connections.testModelProviderConnectionVersion.execute(
      scope,
      {
        connectionId: route.connectionId,
        connectionVersionId: route.connectionVersionId,
        model: parsed.data.model,
        modelProfileVersionId: parsed.data.modelProfileVersionId,
      },
    );
    sendJson(
      response,
      200,
      modelProviderConnectionTestResourceSchema.parse(result),
    );
    return;
  }

  if (method === "GET") {
    const connection = await connections.getModelProviderConnection.execute(
      scope,
      route.connectionId,
    );
    const version = await connections.getModelProviderConnectionVersion.execute(
      scope,
      {
        connectionId: route.connectionId,
        connectionVersionId: route.connectionVersionId,
      },
    );
    sendJson(response, 200, toConnectionVersionResource(connection, version));
    return;
  }

  sendJson(response, 405, { status: "method_not_allowed" }, { allow: "GET" });
}

function matchModelProviderConnectionRoute(
  path: string,
): ModelProviderConnectionRoute | undefined {
  if (
    path === "/v1/model-provider-connections" ||
    path === "/v1/model-provider-connections/"
  ) {
    return { kind: "collection" };
  }

  if (!path.startsWith("/v1/model-provider-connections/")) {
    return undefined;
  }

  const segments = path
    .slice("/v1/model-provider-connections/".length)
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeURIComponent(segment));

  if (segments.length === 1 && segments[0] !== undefined) {
    return {
      kind: "item",
      connectionId: segments[0] as ModelProviderConnectionId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "archive"
  ) {
    return {
      kind: "archive",
      connectionId: segments[0] as ModelProviderConnectionId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "restore"
  ) {
    return {
      kind: "restore",
      connectionId: segments[0] as ModelProviderConnectionId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "dependencies"
  ) {
    return {
      kind: "dependencies",
      connectionId: segments[0] as ModelProviderConnectionId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "versions"
  ) {
    return {
      kind: "versions",
      connectionId: segments[0] as ModelProviderConnectionId,
    };
  }

  if (
    segments.length === 4 &&
    segments[0] !== undefined &&
    segments[1] === "versions" &&
    segments[2] !== undefined &&
    segments[3] === "models"
  ) {
    return {
      kind: "models",
      connectionId: segments[0] as ModelProviderConnectionId,
      connectionVersionId: segments[2] as ModelProviderConnectionVersionId,
    };
  }

  if (
    segments.length === 4 &&
    segments[0] !== undefined &&
    segments[1] === "versions" &&
    segments[2] !== undefined &&
    segments[3] === "test"
  ) {
    return {
      kind: "test",
      connectionId: segments[0] as ModelProviderConnectionId,
      connectionVersionId: segments[2] as ModelProviderConnectionVersionId,
    };
  }

  if (
    segments.length === 3 &&
    segments[0] !== undefined &&
    segments[1] === "versions" &&
    segments[2] !== undefined
  ) {
    return {
      kind: "version",
      connectionId: segments[0] as ModelProviderConnectionId,
      connectionVersionId: segments[2] as ModelProviderConnectionVersionId,
    };
  }

  return undefined;
}

function toConnectionResource(connection: ModelProviderConnection) {
  return modelProviderConnectionResourceSchema.parse({
    id: connection.id,
    workspaceId: connection.workspaceId,
    key: connection.key,
    name: connection.name,
    provider: connection.provider,
    ...connectionLifecycleFields(connection),
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString(),
  });
}

function connectionLifecycleFields(connection: ModelProviderConnection) {
  return {
    status: connection.status,
    ...(connection.archivedAt === undefined
      ? {}
      : { archivedAt: connection.archivedAt.toISOString() }),
  };
}

function toConnectionListResource(
  connections: readonly ModelProviderConnection[],
) {
  return modelProviderConnectionListResourceSchema.parse({
    connections: connections.map((connection) => ({
      id: connection.id,
      workspaceId: connection.workspaceId,
      key: connection.key,
      name: connection.name,
      provider: connection.provider,
      ...connectionLifecycleFields(connection),
      createdAt: connection.createdAt.toISOString(),
      updatedAt: connection.updatedAt.toISOString(),
    })),
  });
}

function toConnectionVersionResource(
  connection: ModelProviderConnection,
  version: ModelProviderConnectionVersion,
) {
  return modelProviderConnectionVersionResourceSchema.parse(
    mapModelProviderConnectionVersionToResource({ connection, version }),
  );
}

function toConnectionVersionListResource(
  connection: ModelProviderConnection,
  versions: readonly ModelProviderConnectionVersion[],
  verificationViews: ReadonlyArray<{
    readonly connectionVersionId: string;
    readonly kind: "ACCOUNT" | "INFERENCE";
    readonly outcome: "TESTING" | "READY" | "FAILED";
    readonly checkedAt: Date;
    readonly lastSuccessAt: Date | undefined;
    readonly failureCode: string | undefined;
    readonly diagnostics:
      { readonly summary?: string; readonly providerCode?: string } | undefined;
    readonly bindingCredentialVersionId: string | undefined;
    readonly testedModel: string | undefined;
    readonly credentialUsable: boolean;
  }> = [],
) {
  const verificationByVersionId = new Map(
    verificationViews.map((view) => [view.connectionVersionId, view]),
  );
  const payload = {
    versions: versions.map((version) => {
      const mapped = mapModelProviderConnectionVersionToResource({
        connection,
        version,
      });
      const verification = verificationByVersionId.get(version.id);
      return {
        ...mapped,
        ...(verification === undefined
          ? {}
          : {
              verification: {
                kind: verification.kind,
                outcome: verification.outcome,
                checkedAt: verification.checkedAt.toISOString(),
                ...(verification.lastSuccessAt === undefined
                  ? {}
                  : {
                      lastSuccessAt: verification.lastSuccessAt.toISOString(),
                    }),
                ...(verification.failureCode !== undefined &&
                verification.failureCode.length > 0
                  ? { failureCode: verification.failureCode }
                  : {}),
                ...((): Record<string, never> | { diagnostics: object } => {
                  const diagnostics =
                    toPublicModelConnectivityVerificationDiagnostics(
                      verification.diagnostics,
                    );
                  return diagnostics === undefined ? {} : { diagnostics };
                })(),
                ...(verification.bindingCredentialVersionId === undefined
                  ? {}
                  : {
                      bindingCredentialVersionId:
                        verification.bindingCredentialVersionId,
                    }),
                ...(verification.testedModel !== undefined &&
                verification.testedModel.length > 0
                  ? { testedModel: verification.testedModel }
                  : {}),
                credentialUsable: verification.credentialUsable,
              },
            }),
      };
    }),
  };
  return modelProviderConnectionVersionListResourceSchema.parse(payload);
}

export const V1_HTTP_ROUTES = [
  { method: "GET", path: "/v1/model-provider-connections" },
  { method: "POST", path: "/v1/model-provider-connections" },
  {
    method: "GET",
    path: "/v1/model-provider-connections/:connectionId",
  },
  {
    method: "PATCH",
    path: "/v1/model-provider-connections/:connectionId",
  },
  {
    method: "DELETE",
    path: "/v1/model-provider-connections/:connectionId",
  },
  {
    method: "POST",
    path: "/v1/model-provider-connections/:connectionId/archive",
  },
  {
    method: "POST",
    path: "/v1/model-provider-connections/:connectionId/restore",
  },
  {
    method: "GET",
    path: "/v1/model-provider-connections/:connectionId/dependencies",
  },
  {
    method: "GET",
    path: "/v1/model-provider-connections/:connectionId/versions",
  },
  {
    method: "POST",
    path: "/v1/model-provider-connections/:connectionId/versions",
  },
  {
    method: "GET",
    path: "/v1/model-provider-connections/:connectionId/versions/:connectionVersionId",
  },
  {
    method: "POST",
    path: "/v1/model-provider-connections/:connectionId/versions/:connectionVersionId/test",
  },
  {
    method: "GET",
    path: "/v1/model-provider-connections/:connectionId/versions/:connectionVersionId/models",
  },
] as const;

/**
 * GET .../models requires workspace READ. It lists the provider catalog for
 * one connection version. It does not execute the model and does not prove
 * inference access. EXECUTE remains required for connectivity tests.
 */
async function listDiscoveredModels(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  route: Extract<ModelProviderConnectionRoute, { kind: "models" }>,
  connections: ModelProviderConnectionApplication,
  scope: ReturnType<typeof requireControlPlaneScope>,
  discovery: ModelProviderConnectionResolver | undefined,
): Promise<void> {
  if (method !== "GET") {
    sendJson(response, 405, { status: "method_not_allowed" }, { allow: "GET" });
    return;
  }
  if (discovery === undefined) {
    sendJson(response, 503, {
      status: "error",
      code: "provider_model_discovery_unavailable",
      message: "OSVA could not retrieve the model catalog.",
      requestId: resolveRequestId(),
    });
    return;
  }

  await connections.getModelProviderConnection.execute(
    scope,
    route.connectionId,
  );
  await connections.getModelProviderConnectionVersion.execute(scope, {
    connectionId: route.connectionId,
    connectionVersionId: route.connectionVersionId,
  });

  const controller = new AbortController();
  request.once("aborted", () => {
    controller.abort();
  });
  const catalog = await discovery.discoverModels({
    workspaceId: requireControlPlaneWorkspaceId(),
    connectionId: route.connectionId,
    connectionVersionId: route.connectionVersionId,
    refresh: discoveryRefreshRequested(request),
    signal: controller.signal,
  });
  sendJson(response, 200, providerModelCatalogSchema.parse(catalog));
}

function discoveryRefreshRequested(request: IncomingMessage): boolean {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const refresh = url.searchParams.get("refresh");
  return refresh === "1" || refresh === "true";
}

function sendDiscoveryError(
  response: ServerResponse,
  error: ProviderModelDiscoveryError,
): void {
  const status =
    error.code === "quota"
      ? 429
      : error.code === "rate_limited"
        ? 429
        : error.code === "timeout"
          ? 504
          : error.code === "unavailable"
            ? 502
            : 422;
  sendJson(response, status, {
    status: "error",
    code: `provider_model_discovery_${error.code}`,
    message: error.message,
    requestId: resolveRequestId(),
  });
}
