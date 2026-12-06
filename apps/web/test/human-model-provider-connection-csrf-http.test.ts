import {
  AUTHENTICATION_METHODS,
  HUMAN_WORKSPACE_ROLES,
  OSVA_WORKSPACE_ID_HEADER,
  PUBLIC_API_ERROR_CODES,
  USER_STATUSES,
  type UserId,
  type WorkspaceId,
  type WorkspaceMembershipId,
} from "@osva-ai/contracts";
import { User, WorkspaceMembership } from "@osva/domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  closeServers,
  createTwoWorkspaceHarness,
  fetchV1,
  WS_A,
} from "./two-workspace-harness.js";

const CONSOLE_BROWSER_ORIGIN = "http://127.0.0.1:4174";
const WEB_ONLY_TRUSTED_ORIGIN = "http://127.0.0.1:3000";
const OWNER = "user-mpc-owner" as UserId;
const NOW = new Date("2026-01-15T12:00:00.000Z");

function ownerHumanAuth(trustedOrigins: readonly string[]) {
  const membership = WorkspaceMembership.create({
    id: "wm-mpc-owner" as WorkspaceMembershipId,
    workspaceId: WS_A,
    userId: OWNER,
    role: HUMAN_WORKSPACE_ROLES.OWNER,
    createdAt: NOW,
  });
  const user = User.create({
    id: OWNER,
    email: "owner-mpc@example.com",
    displayName: "Owner",
    status: USER_STATUSES.ACTIVE,
    createdAt: NOW,
  });

  return {
    trustedOrigins: [...trustedOrigins],
    humanAuthentication: {
      async signOut() {},
      async getSession(token: string) {
        return token === "sess-owner"
          ? { userId: OWNER, sessionId: "sess-owner" }
          : null;
      },
    },
    users: {
      async save() {},
      async findById(id: UserId) {
        return id === OWNER ? user : null;
      },
      async findByEmail() {
        return user;
      },
    },
    workspaceMemberships: {
      async save() {},
      async findById() {
        return null;
      },
      async findByWorkspaceAndUser(workspaceId: WorkspaceId, userId: UserId) {
        return workspaceId === WS_A && userId === OWNER ? membership : null;
      },
      async listByWorkspaceId() {
        return [];
      },
      async listByUserId(userId: UserId) {
        return userId === OWNER ? [membership] : [];
      },
      async countByWorkspaceAndRole() {
        return 0;
      },
    },
  };
}

describe("human model provider connection CSRF", () => {
  const servers: import("node:http").Server[] = [];
  const logSpy = vi.spyOn(console, "log");

  afterEach(async () => {
    logSpy.mockClear();
    await closeServers(servers);
  });

  it("denies Console-proxied POST /v1/model-provider-connections when the console origin is not trusted", async () => {
    const harness = await createTwoWorkspaceHarness(servers, {
      humanAuth: ownerHumanAuth([WEB_ONLY_TRUSTED_ORIGIN]) as never,
      authenticateHumanSession: async () => ({
        authenticationMethod: AUTHENTICATION_METHODS.HUMAN_SESSION,
        userId: OWNER,
        sessionId: "sess-owner",
      }),
    });

    const denied = await fetchV1(
      `${harness.origin}/v1/model-provider-connections`,
      {
        method: "POST",
        headers: {
          cookie: "osva.session_token=sess-owner",
          origin: CONSOLE_BROWSER_ORIGIN,
          [OSVA_WORKSPACE_ID_HEADER]: WS_A,
        },
        body: {
          key: "anthropic-connection",
          name: "Anthropic connection",
          provider: "ANTHROPIC",
        },
      },
    );

    expect(denied.status).toBe(403);
    expect((denied.body as { code?: string }).code).toBe(
      PUBLIC_API_ERROR_CODES.PERMISSION_DENIED,
    );
    expect(
      logSpy.mock.calls.some((call) => {
        const payload = call[0];
        if (typeof payload !== "string") {
          return false;
        }
        const parsed = JSON.parse(payload) as {
          event?: string;
          reason?: string;
          pathname?: string;
        };
        return (
          parsed.event === "human.control_plane.denied" &&
          parsed.reason === "untrusted_origin" &&
          parsed.pathname === "/v1/model-provider-connections"
        );
      }),
    ).toBe(true);
  });

  it("allows OWNER POST /v1/model-provider-connections when the console browser origin is trusted", async () => {
    const harness = await createTwoWorkspaceHarness(servers, {
      humanAuth: ownerHumanAuth([CONSOLE_BROWSER_ORIGIN]) as never,
      authenticateHumanSession: async () => ({
        authenticationMethod: AUTHENTICATION_METHODS.HUMAN_SESSION,
        userId: OWNER,
        sessionId: "sess-owner",
      }),
    });

    const created = await fetchV1(
      `${harness.origin}/v1/model-provider-connections`,
      {
        method: "POST",
        headers: {
          cookie: "osva.session_token=sess-owner",
          origin: CONSOLE_BROWSER_ORIGIN,
          [OSVA_WORKSPACE_ID_HEADER]: WS_A,
        },
        body: {
          key: "anthropic-connection",
          name: "Anthropic connection",
          provider: "ANTHROPIC",
        },
      },
    );

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      key: "anthropic-connection",
      provider: "ANTHROPIC",
    });
  });
});
