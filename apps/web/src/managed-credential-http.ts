import type { IncomingMessage, ServerResponse } from "node:http";

import type {
  ManagedCredentialId,
  ManagedCredentialVersionId,
} from "@osva-ai/contracts";
import {
  createManagedCredentialRequestSchema,
  managedCredentialCreatedResourceSchema,
  managedCredentialLifecycleRequestSchema,
  managedCredentialListResourceSchema,
  managedCredentialResourceSchema,
  managedCredentialVersionMetadataSchema,
  rotateManagedCredentialRequestSchema,
} from "@osva-ai/contracts/schemas";
import type { ManagedCredentialApplication } from "@osva/domain";

import { requireControlPlaneScope } from "./control-plane-http.js";
import { sendHttpError } from "./http-errors.js";
import { readJsonBody, sendJson } from "./json.js";

export async function handleManagedCredentialRequest(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  path: string,
  credentials: ManagedCredentialApplication,
): Promise<boolean> {
  const route = matchManagedCredentialRoute(path);
  if (route === undefined) {
    return false;
  }

  try {
    await dispatchManagedCredentialRoute(
      request,
      response,
      method,
      route,
      credentials,
    );
  } catch (error) {
    sendHttpError(response, error);
  }

  return true;
}

type ManagedCredentialRoute =
  | { readonly kind: "collection" }
  | { readonly kind: "item"; readonly credentialId: ManagedCredentialId }
  | { readonly kind: "versions"; readonly credentialId: ManagedCredentialId }
  | {
      readonly kind: "revoke-version";
      readonly credentialId: ManagedCredentialId;
      readonly credentialVersionId: ManagedCredentialVersionId;
    }
  | { readonly kind: "disable"; readonly credentialId: ManagedCredentialId }
  | { readonly kind: "revoke"; readonly credentialId: ManagedCredentialId }
  | { readonly kind: "enable"; readonly credentialId: ManagedCredentialId };

async function dispatchManagedCredentialRoute(
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
  route: ManagedCredentialRoute,
  credentials: ManagedCredentialApplication,
): Promise<void> {
  const scope = requireControlPlaneScope();

  if (route.kind === "collection") {
    if (method === "GET") {
      const list = await credentials.list(scope);
      sendJson(
        response,
        200,
        managedCredentialListResourceSchema.parse({ credentials: list }),
      );
      return;
    }

    if (method === "POST") {
      const parsed = createManagedCredentialRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const created = await credentials.create(scope, parsed.data);
      sendJson(
        response,
        created.outcome === "replay" ? 200 : 201,
        managedCredentialCreatedResourceSchema.parse({
          credential: created.credential,
          version: created.version,
        }),
      );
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
      const resource = await credentials.get(scope, route.credentialId);
      sendJson(response, 200, managedCredentialResourceSchema.parse(resource));
      return;
    }

    sendJson(response, 405, { status: "method_not_allowed" }, { allow: "GET" });
    return;
  }

  if (route.kind === "versions") {
    if (method === "POST") {
      const parsed = rotateManagedCredentialRequestSchema.safeParse(
        await readJsonBody(request),
      );
      if (!parsed.success) {
        sendJson(response, 400, { status: "invalid_request" });
        return;
      }

      const created = await credentials.rotate(scope, {
        credentialId: route.credentialId,
        secret: parsed.data.secret,
        allowsCustomEndpoints: parsed.data.allowsCustomEndpoints,
        approvedCustomEndpoint: parsed.data.approvedCustomEndpoint,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      sendJson(
        response,
        created.outcome === "replay" ? 200 : 201,
        managedCredentialCreatedResourceSchema.parse({
          credential: created.credential,
          version: created.version,
        }),
      );
      return;
    }

    sendJson(
      response,
      405,
      { status: "method_not_allowed" },
      { allow: "POST" },
    );
    return;
  }

  if (route.kind === "revoke-version") {
    if (method !== "POST") {
      sendJson(
        response,
        405,
        { status: "method_not_allowed" },
        { allow: "POST" },
      );
      return;
    }
    const parsed = managedCredentialLifecycleRequestSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      sendJson(response, 400, { status: "invalid_request" });
      return;
    }
    const version = await credentials.revokeVersion(
      scope,
      route.credentialId,
      route.credentialVersionId,
    );
    sendJson(response, 200, {
      version: managedCredentialVersionMetadataSchema.parse(version),
    });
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

  const parsed = managedCredentialLifecycleRequestSchema.safeParse(
    await readJsonBody(request),
  );
  if (!parsed.success) {
    sendJson(response, 400, { status: "invalid_request" });
    return;
  }

  const credential =
    route.kind === "disable"
      ? await credentials.disable(scope, route.credentialId)
      : route.kind === "enable"
        ? await credentials.enable(scope, route.credentialId)
        : await credentials.revoke(scope, route.credentialId);
  sendJson(response, 200, { credential });
}

function matchManagedCredentialRoute(
  path: string,
): ManagedCredentialRoute | undefined {
  if (
    path === "/v1/managed-credentials" ||
    path === "/v1/managed-credentials/"
  ) {
    return { kind: "collection" };
  }

  if (!path.startsWith("/v1/managed-credentials/")) {
    return undefined;
  }

  const segments = path
    .slice("/v1/managed-credentials/".length)
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeURIComponent(segment));

  if (segments.length === 1 && segments[0] !== undefined) {
    return {
      kind: "item",
      credentialId: segments[0] as ManagedCredentialId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "versions"
  ) {
    return {
      kind: "versions",
      credentialId: segments[0] as ManagedCredentialId,
    };
  }

  if (
    segments.length === 4 &&
    segments[0] !== undefined &&
    segments[1] === "versions" &&
    segments[2] !== undefined &&
    segments[3] === "revoke"
  ) {
    return {
      kind: "revoke-version",
      credentialId: segments[0] as ManagedCredentialId,
      credentialVersionId: segments[2] as ManagedCredentialVersionId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "disable"
  ) {
    return {
      kind: "disable",
      credentialId: segments[0] as ManagedCredentialId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "revoke"
  ) {
    return {
      kind: "revoke",
      credentialId: segments[0] as ManagedCredentialId,
    };
  }

  if (
    segments.length === 2 &&
    segments[0] !== undefined &&
    segments[1] === "enable"
  ) {
    return {
      kind: "enable",
      credentialId: segments[0] as ManagedCredentialId,
    };
  }

  return undefined;
}

export const V1_HTTP_ROUTES = [
  { method: "GET", path: "/v1/managed-credentials" },
  { method: "POST", path: "/v1/managed-credentials" },
  { method: "GET", path: "/v1/managed-credentials/:credentialId" },
  { method: "POST", path: "/v1/managed-credentials/:credentialId/versions" },
  {
    method: "POST",
    path: "/v1/managed-credentials/:credentialId/versions/:versionId/revoke",
  },
  { method: "POST", path: "/v1/managed-credentials/:credentialId/disable" },
  { method: "POST", path: "/v1/managed-credentials/:credentialId/revoke" },
  { method: "POST", path: "/v1/managed-credentials/:credentialId/enable" },
] as const;
