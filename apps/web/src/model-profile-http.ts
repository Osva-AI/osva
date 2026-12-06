import type { IncomingMessage, ServerResponse } from "node:http";
import type { ModelProfileId, ModelProfileVersionId } from "@osva-ai/contracts";
import {
  createModelProfileRequestSchema,
  createModelProfileVersionRequestSchema,
  modelProfileListResourceSchema,
  modelProfileResourceSchema,
  modelProfileVersionListResourceSchema,
  modelProfileVersionResourceSchema,
  modelResourceDependencyReportSchema,
  modelResourceUsageSummarySchema,
  updateModelProfileRequestSchema,
} from "@osva-ai/contracts/schemas";
import type {
  ModelProfile,
  ModelProfileApplication,
  ModelProfileVersion,
  ModelProfileVersionVerificationView,
} from "@osva/domain";
import { toPublicModelConnectivityVerificationDiagnostics } from "@osva/domain";
import {
  requireControlPlaneScope,
  requireControlPlaneWorkspaceId,
} from "./control-plane-http.js";
import { sendHttpError } from "./http-errors.js";
import { readJsonBody, sendJson } from "./json.js";

export async function handleModelProfileRegistryRequest(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  path: string,
  modelProfiles: ModelProfileApplication,
): Promise<boolean> {
  if (
    path === "/v1/model-resource-dependencies" ||
    path === "/v1/model-resource-dependencies/"
  ) {
    try {
      if (method !== "GET") {
        sendJson(
          response,
          405,
          { status: "method_not_allowed" },
          { allow: "GET" },
        );
        return true;
      }
      const summary = await modelProfiles.summarizeModelResourceUsage.execute(
        requireControlPlaneScope(),
      );
      sendJson(response, 200, modelResourceUsageSummarySchema.parse(summary));
    } catch (error) {
      sendHttpError(response, error);
    }
    return true;
  }

  const route = matchModelProfileRoute(path);
  if (route === undefined) {
    return false;
  }

  try {
    await dispatchModelProfileRoute(
      request,
      response,
      method,
      route,
      modelProfiles,
    );
  } catch (error) {
    sendHttpError(response, error);
  }

  return true;
}

type ModelProfileRoute =
  | { readonly kind: "collection" }
  | { readonly kind: "item"; readonly modelProfileId: ModelProfileId }
  | { readonly kind: "archive"; readonly modelProfileId: ModelProfileId }
  | { readonly kind: "restore"; readonly modelProfileId: ModelProfileId }
  | { readonly kind: "dependencies"; readonly modelProfileId: ModelProfileId }
  | { readonly kind: "versions"; readonly modelProfileId: ModelProfileId }
  | {
      readonly kind: "version";
      readonly modelProfileId: ModelProfileId;
      readonly modelProfileVersionId: ModelProfileVersionId;
    };

async function dispatchModelProfileRoute(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  route: ModelProfileRoute,
  modelProfiles: ModelProfileApplication,
): Promise<void> {
  const scope = requireControlPlaneScope();
  if (route.kind === "collection") {
    if (method === "GET") {
      const list = await modelProfiles.listModelProfiles.execute(scope);
      sendJson(response, 200, toModelProfileListResource(list));
      return;
    }

    if (method === "POST") {
      const parsed = createModelProfileRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const created = await modelProfiles.createModelProfile.execute(scope, {
        ...parsed.data,
        workspaceId: requireControlPlaneWorkspaceId(),
      });
      sendJson(response, 201, toModelProfileResource(created));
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
      const profile = await modelProfiles.getModelProfile.execute(
        scope,
        route.modelProfileId,
      );
      sendJson(response, 200, toModelProfileResource(profile));
      return;
    }

    if (method === "PATCH") {
      const parsed = updateModelProfileRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const updated = await modelProfiles.updateModelProfileMetadata.execute(
        scope,
        {
          modelProfileId: route.modelProfileId,
          name: parsed.data.name,
        },
      );
      sendJson(response, 200, toModelProfileResource(updated));
      return;
    }

    if (method === "DELETE") {
      await modelProfiles.deleteModelProfile.execute(
        scope,
        route.modelProfileId,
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
        await modelProfiles.inspectModelProfileDependencies.execute(
          scope,
          route.modelProfileId,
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
    const profile =
      route.kind === "archive"
        ? await modelProfiles.archiveModelProfile.execute(
            scope,
            route.modelProfileId,
          )
        : await modelProfiles.restoreModelProfile.execute(
            scope,
            route.modelProfileId,
          );
    sendJson(response, 200, toModelProfileResource(profile));
    return;
  }

  if (route.kind === "versions") {
    if (method === "GET") {
      const versions = await modelProfiles.listModelProfileVersions.execute(
        scope,
        route.modelProfileId,
      );
      const verificationViews =
        await modelProfiles.listModelProfileVersionVerifications.execute(
          scope,
          route.modelProfileId,
        );
      sendJson(
        response,
        200,
        toModelProfileVersionListResource(versions, verificationViews),
      );
      return;
    }

    if (method === "POST") {
      const parsed = createModelProfileVersionRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const created = await modelProfiles.appendModelProfileVersion.execute(
        scope,
        {
          modelProfileId: route.modelProfileId,
          provider: parsed.data.provider,
          model: parsed.data.model,
          pricing: parsed.data.pricing,
          modelProviderConnectionVersionId:
            parsed.data.modelProviderConnectionVersionId,
        },
      );
      sendJson(response, 201, toModelProfileVersionResource(created));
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

  if (method === "GET") {
    const version = await modelProfiles.getModelProfileVersion.execute(scope, {
      modelProfileId: route.modelProfileId,
      modelProfileVersionId: route.modelProfileVersionId,
    });
    sendJson(response, 200, toModelProfileVersionResource(version));
    return;
  }

  sendJson(response, 405, { status: "method_not_allowed" }, { allow: "GET" });
}

function matchModelProfileRoute(path: string): ModelProfileRoute | undefined {
  if (path === "/v1/model-profiles" || path === "/v1/model-profiles/") {
    return { kind: "collection" };
  }

  if (!path.startsWith("/v1/model-profiles/")) {
    return undefined;
  }

  const segments = path
    .slice("/v1/model-profiles/".length)
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeURIComponent(segment));

  if (segments.length === 1 && segments[0] !== undefined) {
    return { kind: "item", modelProfileId: segments[0] as ModelProfileId };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "archive"
  ) {
    return {
      kind: "archive",
      modelProfileId: segments[0] as ModelProfileId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "restore"
  ) {
    return {
      kind: "restore",
      modelProfileId: segments[0] as ModelProfileId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "dependencies"
  ) {
    return {
      kind: "dependencies",
      modelProfileId: segments[0] as ModelProfileId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "versions"
  ) {
    return { kind: "versions", modelProfileId: segments[0] as ModelProfileId };
  }

  if (
    segments.length === 3 &&
    segments[0] !== undefined &&
    segments[1] === "versions" &&
    segments[2] !== undefined
  ) {
    return {
      kind: "version",
      modelProfileId: segments[0] as ModelProfileId,
      modelProfileVersionId: segments[2] as ModelProfileVersionId,
    };
  }

  return undefined;
}

function toModelProfileResource(profile: ModelProfile) {
  return modelProfileResourceSchema.parse({
    id: profile.id,
    workspaceId: profile.workspaceId,
    key: profile.key,
    name: profile.name,
    ...lifecycleFields(profile),
    createdAt: profile.createdAt.toISOString(),
  });
}

function lifecycleFields(resource: {
  readonly status: "ACTIVE" | "ARCHIVED";
  readonly archivedAt?: Date;
}) {
  return {
    status: resource.status,
    ...(resource.archivedAt === undefined
      ? {}
      : { archivedAt: resource.archivedAt.toISOString() }),
  };
}

function toModelProfileListResource(profiles: readonly ModelProfile[]) {
  return modelProfileListResourceSchema.parse({
    modelProfiles: profiles.map((profile) => ({
      id: profile.id,
      workspaceId: profile.workspaceId,
      key: profile.key,
      name: profile.name,
      ...lifecycleFields(profile),
      createdAt: profile.createdAt.toISOString(),
    })),
  });
}

function toModelProfileVersionResource(
  version: ModelProfileVersion,
  verification?: ModelProfileVersionVerificationView,
) {
  return modelProfileVersionResourceSchema.parse({
    id: version.id,
    modelProfileId: version.modelProfileId,
    version: version.version,
    provider: version.provider,
    model: version.model,
    pricing: version.pricing,
    modelProviderConnectionVersionId: version.modelProviderConnectionVersionId,
    createdAt: version.createdAt.toISOString(),
    ...(verification === undefined
      ? {}
      : {
          verification: {
            outcome: verification.outcome,
            checkedAt: verification.checkedAt.toISOString(),
            ...(verification.lastSuccessAt === undefined
              ? {}
              : { lastSuccessAt: verification.lastSuccessAt.toISOString() }),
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
            bindingConnectionVersionId: verification.bindingConnectionVersionId,
            ...(verification.bindingCredentialVersionId === undefined
              ? {}
              : {
                  bindingCredentialVersionId:
                    verification.bindingCredentialVersionId,
                }),
            appliesToCurrentBinding: verification.appliesToCurrentBinding,
            credentialUsable: verification.credentialUsable,
          },
        }),
  });
}

function toModelProfileVersionListResource(
  versions: readonly ModelProfileVersion[],
  verificationViews: readonly ModelProfileVersionVerificationView[] = [],
) {
  const verificationsByVersionId = new Map(
    verificationViews.map((view) => [view.modelProfileVersionId, view]),
  );
  return modelProfileVersionListResourceSchema.parse({
    versions: versions.map((version) =>
      toModelProfileVersionResource(
        version,
        verificationsByVersionId.get(version.id),
      ),
    ),
  });
}
export const V1_HTTP_ROUTES = [
  { method: "GET", path: "/v1/model-profiles" },
  { method: "POST", path: "/v1/model-profiles" },
  { method: "GET", path: "/v1/model-profiles/:modelProfileId" },
  { method: "PATCH", path: "/v1/model-profiles/:modelProfileId" },
  { method: "DELETE", path: "/v1/model-profiles/:modelProfileId" },
  { method: "POST", path: "/v1/model-profiles/:modelProfileId/archive" },
  { method: "POST", path: "/v1/model-profiles/:modelProfileId/restore" },
  { method: "GET", path: "/v1/model-profiles/:modelProfileId/dependencies" },
  { method: "GET", path: "/v1/model-resource-dependencies" },
  { method: "GET", path: "/v1/model-profiles/:modelProfileId/versions" },
  { method: "POST", path: "/v1/model-profiles/:modelProfileId/versions" },
  {
    method: "GET",
    path: "/v1/model-profiles/:modelProfileId/versions/:modelProfileVersionId",
  },
] as const;
