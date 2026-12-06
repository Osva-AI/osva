import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "../src/client/context/auth-context";
import { ModelConnectionsPage } from "../src/client/routes/model-connections-page";
import { ModelsPage } from "../src/client/routes/models-page";
import { json, stubHumanSessionFetch } from "./human-auth-fetch-stub";

function renderModels(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/models" element={<ModelsPage />} />
            <Route
              path="/models/connections"
              element={<ModelConnectionsPage />}
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ModelsPage UI.1", () => {
  it("shows read-only guidance for viewers and onboarding without setup form", async () => {
    stubHumanSessionFetch("VIEWER", "ws-1", (url, init) => {
      const method = init?.method ?? "GET";
      if (url.includes("/api/v1/model-profiles") && method === "GET") {
        if (url.includes("/versions")) {
          return json({ versions: [] });
        }
        return json({ modelProfiles: [] });
      }
      if (
        url.includes("/api/v1/model-provider-connections") &&
        method === "GET"
      ) {
        if (url.includes("/versions")) {
          return json({ versions: [] });
        }
        return json({ connections: [] });
      }
      return undefined;
    });

    renderModels("/models");

    await waitFor(() => {
      expect(screen.getByTestId("models-empty-onboarding")).toBeTruthy();
    });
    expect(screen.getByText(/Read-only access/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Set up a model" })).toBeNull();
  });

  it("shows empty onboarding for developers and lists models when populated", async () => {
    stubHumanSessionFetch("DEVELOPER", "ws-1", (url, init) => {
      const method = init?.method ?? "GET";
      if (url.includes("/api/v1/model-profiles") && method === "GET") {
        if (url.includes("/versions")) {
          return json({
            versions: [
              {
                id: "mpv-1",
                modelProfileId: "mp-1",
                version: 1,
                provider: "OPENAI",
                model: "gpt-4o",
                modelProviderConnectionVersionId: "conn-ver-1",
                createdAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          });
        }
        return json({
          modelProfiles: [
            {
              id: "mp-1",
              workspaceId: "ws-1",
              key: "primary",
              name: "Primary",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (
        url.includes("/api/v1/model-provider-connections") &&
        method === "GET"
      ) {
        if (url.includes("/versions")) {
          return json({
            versions: [
              {
                id: "conn-ver-1",
                connectionId: "conn-1",
                version: 1,
                provider: "OPENAI",
                credential: { configured: true },
                createdAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          });
        }
        return json({
          connections: [
            {
              id: "conn-1",
              workspaceId: "ws-1",
              key: "openai",
              name: "Workspace OpenAI",
              provider: "OPENAI",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      return undefined;
    });

    renderModels("/models");

    await waitFor(() => {
      expect(
        screen.getAllByRole("link", { name: "Primary" }).length,
      ).toBeGreaterThan(0);
    });
    expect(screen.getByRole("button", { name: "Add model" })).toBeTruthy();
    expect(screen.queryByTestId("models-empty-onboarding")).toBeNull();
    expect(
      screen.getAllByRole("link", { name: "Primary" })[0]?.getAttribute("href"),
    ).toBe("/models/mp-1");
    expect(screen.getAllByTestId("models-list-refresh")).toHaveLength(1);
    expect(screen.getAllByText("Not verified").length).toBeGreaterThan(0);
  });

  it("shows agent usage and explains a blocked delete", async () => {
    stubHumanSessionFetch("ADMIN", "ws-1", (url, init) => {
      const method = init?.method ?? "GET";
      if (url.includes("/api/v1/model-resource-dependencies")) {
        return json({
          complete: true,
          modelProfiles: [
            {
              id: "mp-1",
              currentCount: 0,
              historicalCount: 0,
            },
          ],
          modelProviderConnections: [],
        });
      }
      if (url.includes("/dependencies") && method === "GET") {
        return json({
          complete: true,
          resourceKind: "model_profile",
          resourceId: "mp-1",
          currentCount: 1,
          historicalCount: 0,
          deletable: false,
          samples: [
            {
              kind: "agent",
              id: "agent-1",
              label: "Support agent",
            },
          ],
          retainedCredentials: [],
        });
      }
      if (url.includes("/api/v1/model-profiles") && method === "GET") {
        if (url.includes("/versions")) {
          return json({
            versions: [
              {
                id: "mpv-1",
                modelProfileId: "mp-1",
                version: 1,
                provider: "OPENAI",
                model: "gpt-4o",
                modelProviderConnectionVersionId: "conn-ver-1",
                createdAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          });
        }
        return json({
          modelProfiles: [
            {
              id: "mp-1",
              workspaceId: "ws-1",
              key: "primary",
              name: "Primary",
              status: "ACTIVE",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      if (
        url.includes("/api/v1/model-provider-connections") &&
        method === "GET"
      ) {
        if (url.includes("/versions")) {
          return json({
            versions: [
              {
                id: "conn-ver-1",
                connectionId: "conn-1",
                version: 1,
                provider: "OPENAI",
                credential: { configured: true },
                createdAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          });
        }
        return json({
          connections: [
            {
              id: "conn-1",
              workspaceId: "ws-1",
              key: "openai",
              name: "Workspace OpenAI",
              provider: "OPENAI",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        });
      }
      return undefined;
    });

    renderModels("/models");

    await waitFor(() => {
      expect(screen.getAllByText("Unused").length).toBeGreaterThan(0);
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "More actions" })[0]!,
    );
    fireEvent.click(screen.getAllByRole("menuitem", { name: "Delete" })[0]!);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /is in use/i })).toBeTruthy();
    });
    expect(
      screen.getByText(/cannot be deleted because other resources depend/i),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Support agent" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Archive model/i })).toBeTruthy();
  });

  it("presents connections empty state without inline create form", async () => {
    stubHumanSessionFetch("DEVELOPER", "ws-1", (url, init) => {
      const method = init?.method ?? "GET";
      if (
        url.includes("/api/v1/model-provider-connections") &&
        method === "GET"
      ) {
        if (url.includes("/versions")) {
          return json({ versions: [] });
        }
        return json({ connections: [] });
      }
      if (url.includes("/api/v1/model-profiles") && method === "GET") {
        return json({ modelProfiles: [] });
      }
      return undefined;
    });

    renderModels("/models/connections");

    await waitFor(() => {
      expect(screen.getByTestId("models-connections-empty")).toBeTruthy();
    });
    expect(screen.queryByLabelText("Key")).toBeNull();
  });
});
