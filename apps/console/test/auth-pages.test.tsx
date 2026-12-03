import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "../src/client/context/auth-context";
import { LoginPage } from "../src/client/routes/login-page";
import {
  RecoveryPage,
  SetupPage,
} from "../src/client/routes/token-password-page";
import { SelectWorkspacePage } from "../src/client/routes/select-workspace-page";
import {
  RequireAuth,
  RequireWorkspace,
} from "../src/client/components/auth/require-auth";
import { json } from "./human-auth-fetch-stub";
import { clearSelectedWorkspaceId } from "../src/client/lib/workspace-selection";

function renderAuthRoutes(initialPath: string, extraRoutes?: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/setup" element={<SetupPage />} />
            <Route path="/recovery" element={<RecoveryPage />} />
            <Route element={<RequireAuth />}>
              <Route
                path="/select-workspace"
                element={<SelectWorkspacePage />}
              />
              <Route element={<RequireWorkspace />}>
                <Route path="/overview" element={<div>Overview</div>} />
                {extraRoutes}
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    clearSelectedWorkspaceId();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/session")) {
          return json({ code: "unauthorized" }, 401);
        }
        return json({ error: "not found" }, 404);
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function waitForLoginForm(): Promise<void> {
    await screen.findByRole("heading", { name: "Welcome back" });
  }

  it("renders welcome copy and styled form controls", async () => {
    renderAuthRoutes("/login");
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Email/).className).toContain("ui-control");
    expect(screen.getByLabelText(/^Password/).className).toContain(
      "ui-control",
    );
    expect(screen.getByRole("button", { name: "Sign in" }).className).toContain(
      "primary",
    );
  });

  it("toggles password visibility", async () => {
    const user = userEvent.setup();
    renderAuthRoutes("/login");
    await waitForLoginForm();
    const password = screen.getByLabelText(/^Password/) as HTMLInputElement;
    expect(password.type).toBe("password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password.type).toBe("text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password.type).toBe("password");
  });

  it("shows invalid credentials on 401", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/session")) {
        return json({ code: "unauthorized" }, 401);
      }
      if (url.includes("/api/v1/auth/login") && init?.method === "POST") {
        return json({ message: "Unauthorized" }, 401);
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/login");
    await waitForLoginForm();
    await user.type(screen.getByLabelText(/^Email/), "user@test.local");
    await user.type(screen.getByLabelText(/^Password/), "bad-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Email or password is incorrect."),
    ).toBeTruthy();
  });

  it("prevents duplicate login submission while in flight", async () => {
    let resolveLogin: (() => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/session")) {
        return json({ code: "unauthorized" }, 401);
      }
      if (url.includes("/api/v1/auth/login") && init?.method === "POST") {
        await new Promise<void>((resolve) => {
          resolveLogin = resolve;
        });
        return json({ ok: true });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/login");
    await waitForLoginForm();
    await user.type(screen.getByLabelText(/^Email/), "user@test.local");
    await user.type(screen.getByLabelText(/^Password/), "Human-Password-12!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const button = screen.getByRole("button", {
      name: "Sign in",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    resolveLogin?.();
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(
      fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/api/v1/auth/login"),
      ).length,
    ).toBe(1);
  });

  it("redirects to sanitized return path after single-workspace login", async () => {
    let signedIn = false;
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/session")) {
        if (!signedIn) {
          return json({ code: "unauthorized" }, 401);
        }
        return json({
          userId: "user-1",
          sessionId: "session-1",
          expiresAt: "2099-01-01T00:00:00.000Z",
        });
      }
      if (url.includes("/api/v1/auth/me")) {
        return json({
          userId: "user-1",
          email: "user@test.local",
          displayName: "User",
          status: "ACTIVE",
        });
      }
      if (url.includes("/api/v1/auth/login") && init?.method === "POST") {
        signedIn = true;
        return json({ ok: true });
      }
      if (url.includes("/api/v1/auth/workspaces")) {
        return json({
          workspaces: [
            {
              workspaceId: "ws-1",
              name: "Primary",
              role: "ADMIN",
            },
          ],
        });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/login?returnTo=%2Foverview");
    await waitForLoginForm();
    await user.type(screen.getByLabelText(/^Email/), "user@test.local");
    await user.type(screen.getByLabelText(/^Password/), "Human-Password-12!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Overview")).toBeTruthy();
  });
});

describe("SetupPage", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("reads setup token from the URL fragment", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ code: "unauthorized" }, 401)),
    );
    renderAuthRoutes("/setup#token=synthetic-setup-token");
    const tokenInput = (await screen.findByLabelText(
      /^Setup token/,
    )) as HTMLInputElement;
    expect(tokenInput.value).toBe("synthetic-setup-token");
  });

  it("shows password mismatch before submit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ code: "unauthorized" }, 401)),
    );
    const user = userEvent.setup();
    renderAuthRoutes("/setup");
    await user.type(screen.getByLabelText(/^Setup token/), "token");
    await user.type(
      screen.getByLabelText(/^New password/),
      "Human-Password-12!",
    );
    await user.type(
      screen.getByLabelText(/^Confirm new password/),
      "Human-Password-99!",
    );
    await user.tab();
    expect(await screen.findByText("Passwords do not match.")).toBeTruthy();
  });

  it("shows success state after setup completes", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes("/api/v1/auth/setup/complete") &&
        init?.method === "POST"
      ) {
        return json({ ok: true });
      }
      return json({ code: "unauthorized" }, 401);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/setup");
    await user.type(screen.getByLabelText(/^Setup token/), "token-1");
    await user.type(
      screen.getByLabelText(/^New password/),
      "Human-Password-12!",
    );
    await user.type(
      screen.getByLabelText(/^Confirm new password/),
      "Human-Password-12!",
    );
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(await screen.findByText("Account activated")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});

describe("RecoveryPage", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("maps invalid token responses to operator guidance", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (
        url.includes("/api/v1/auth/recovery/complete") &&
        init?.method === "POST"
      ) {
        return json({ message: "bad" }, 400);
      }
      return json({ code: "unauthorized" }, 401);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/recovery");
    await user.type(screen.getByLabelText(/^Recovery token/), "bad");
    await user.type(
      screen.getByLabelText(/^New password/),
      "Human-Password-12!",
    );
    await user.type(
      screen.getByLabelText(/^Confirm new password/),
      "Human-Password-12!",
    );
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(
      await screen.findByText(
        "This token is invalid, expired, or already used.",
      ),
    ).toBeTruthy();
  });
});

describe("SelectWorkspacePage", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists workspaces and selects on click", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/session")) {
          return json({
            userId: "user-1",
            sessionId: "session-1",
            expiresAt: "2099-01-01T00:00:00.000Z",
          });
        }
        if (url.includes("/api/v1/auth/me")) {
          return json({
            userId: "user-1",
            email: "user@test.local",
            displayName: "User",
            status: "ACTIVE",
          });
        }
        if (url.includes("/api/v1/auth/workspaces")) {
          return json({
            workspaces: [
              { workspaceId: "ws-a", name: "Alpha Workspace", role: "ADMIN" },
              {
                workspaceId: "ws-b",
                name: "Beta Workspace",
                role: "DEVELOPER",
              },
            ],
          });
        }
        return json({}, 404);
      }),
    );
    const user = userEvent.setup();
    renderAuthRoutes("/select-workspace");
    expect(
      await screen.findByRole("heading", { name: "Select a workspace" }),
    ).toBeTruthy();
    expect(screen.getByText("Alpha Workspace")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Alpha Workspace/i }));
    expect(await screen.findByText("Overview")).toBeTruthy();
  });
});

describe("RequireWorkspace without memberships", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders no-workspace-access guidance", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/session")) {
          return json({
            userId: "user-1",
            sessionId: "session-1",
            expiresAt: "2099-01-01T00:00:00.000Z",
          });
        }
        if (url.includes("/api/v1/auth/me")) {
          return json({
            userId: "user-1",
            email: "user@test.local",
            displayName: "User",
            status: "ACTIVE",
          });
        }
        if (url.includes("/api/v1/auth/workspaces")) {
          return json({ workspaces: [] });
        }
        return json({}, 404);
      }),
    );
    renderAuthRoutes("/overview");
    expect(
      await screen.findByRole("heading", { name: "No workspace access" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});

describe("Login zero-workspace coherence", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("routes authenticated users with zero memberships to no-workspace-access", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/session")) {
          return json({
            userId: "user-1",
            sessionId: "session-1",
            expiresAt: "2099-01-01T00:00:00.000Z",
          });
        }
        if (url.includes("/api/v1/auth/me")) {
          return json({
            userId: "user-1",
            email: "user@test.local",
            displayName: "User",
            status: "ACTIVE",
          });
        }
        if (url.includes("/api/v1/auth/workspaces")) {
          return json({ workspaces: [] });
        }
        return json({}, 404);
      }),
    );
    renderAuthRoutes("/login");
    expect(
      await screen.findByRole("heading", { name: "No workspace access" }),
    ).toBeTruthy();
  });

  it("navigates to no-workspace-access after login when memberships are empty", async () => {
    let signedIn = false;
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/session")) {
        if (!signedIn) {
          return json({ code: "unauthorized" }, 401);
        }
        return json({
          userId: "user-1",
          sessionId: "session-1",
          expiresAt: "2099-01-01T00:00:00.000Z",
        });
      }
      if (url.includes("/api/v1/auth/me")) {
        return json({
          userId: "user-1",
          email: "user@test.local",
          displayName: "User",
          status: "ACTIVE",
        });
      }
      if (url.includes("/api/v1/auth/login") && init?.method === "POST") {
        signedIn = true;
        return json({ ok: true });
      }
      if (url.includes("/api/v1/auth/workspaces")) {
        return json({ workspaces: [] });
      }
      return json({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderAuthRoutes("/login");
    await screen.findByRole("heading", { name: "Welcome back" });
    await user.type(screen.getByLabelText(/^Email/), "user@test.local");
    await user.type(screen.getByLabelText(/^Password/), "Human-Password-12!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "No workspace access" }),
    ).toBeTruthy();
  });
});

describe("Workspace membership failures", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows retry when workspace retrieval fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/v1/auth/session")) {
          return json({
            userId: "user-1",
            sessionId: "session-1",
            expiresAt: "2099-01-01T00:00:00.000Z",
          });
        }
        if (url.includes("/api/v1/auth/me")) {
          return json({
            userId: "user-1",
            email: "user@test.local",
            displayName: "User",
            status: "ACTIVE",
          });
        }
        if (url.includes("/api/v1/auth/workspaces")) {
          return json({ message: "Unavailable" }, 503);
        }
        return json({}, 404);
      }),
    );
    renderAuthRoutes("/overview");
    expect(
      await screen.findByRole("heading", {
        name: "Could not load workspaces",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
