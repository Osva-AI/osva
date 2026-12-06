import type { ModelProfileId, WorkspaceId } from "@osva-ai/contracts";
import { COMMUNITY_EDITION_ROLES } from "@osva-ai/contracts";
import {
  ModelProfileNotFoundError,
  ModelResourceArchivedError,
  PermissionDeniedError,
  Workspace,
  createModelProfileApplication,
  type ModelResourceLifecycle,
} from "@osva/domain";
import { describe, expect, it } from "vitest";

import { MemoryModelProfileRepository } from "../src/memory-model-profile-repository.js";
import { MemoryWorkspaceRepository } from "../src/memory-workspace-repository.js";
import { NOW, workspaceId } from "./fixtures.js";
import { fakeControlPlaneScope } from "./test-scope.js";

const otherWorkspaceId = "ws-other" as WorkspaceId;

describe("model resource lifecycle authorization", () => {
  it("rejects deletion for a non-administrator and for another workspace", async () => {
    const deleted: string[] = [];
    const lifecycle: ModelResourceLifecycle = {
      async summarize() {
        return {
          complete: true,
          modelProfiles: [],
          modelProviderConnections: [],
        };
      },
      async inspectModelProfile() {
        throw new Error("not used");
      },
      async inspectConnection() {
        throw new Error("not used");
      },
      async deleteModelProfile(input) {
        deleted.push(input.modelProfileId);
      },
      async deleteConnection() {
        throw new Error("not used");
      },
    };
    const { application, modelProfileId } = await harness(lifecycle);
    const viewer = fakeControlPlaneScope(
      workspaceId,
      COMMUNITY_EDITION_ROLES.VIEWER,
    );
    const editor = fakeControlPlaneScope(
      workspaceId,
      COMMUNITY_EDITION_ROLES.EDITOR,
    );
    const admin = fakeControlPlaneScope(workspaceId);
    const otherAdmin = fakeControlPlaneScope(otherWorkspaceId);

    await expect(
      application.deleteModelProfile.execute(viewer, modelProfileId),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(
      application.deleteModelProfile.execute(editor, modelProfileId),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(
      application.deleteModelProfile.execute(otherAdmin, modelProfileId),
    ).rejects.toBeInstanceOf(ModelProfileNotFoundError);
    expect(deleted).toEqual([]);

    await application.deleteModelProfile.execute(admin, modelProfileId);
    expect(deleted).toEqual([modelProfileId]);
  });

  it("rejects a new version of an archived model and allows one after restore", async () => {
    const { application, modelProfileId } = await harness();
    const admin = fakeControlPlaneScope(workspaceId);
    const archived = await application.archiveModelProfile.execute(
      admin,
      modelProfileId,
    );
    expect(archived.status).toBe("ARCHIVED");
    await expect(
      application.appendModelProfileVersion.execute(admin, {
        modelProfileId,
        provider: "OPENAI",
        model: "gpt-4o",
      }),
    ).rejects.toBeInstanceOf(ModelResourceArchivedError);

    const restored = await application.restoreModelProfile.execute(
      admin,
      modelProfileId,
    );
    expect(restored.status).toBe("ACTIVE");
    const version = await application.appendModelProfileVersion.execute(admin, {
      modelProfileId,
      provider: "OPENAI",
      model: "gpt-4o",
    });
    expect(version.model).toBe("gpt-4o");
  });

  it("reports incomplete usage when dependency inspection is not wired", async () => {
    const { application } = await harness();
    const summary = await application.summarizeModelResourceUsage.execute(
      fakeControlPlaneScope(workspaceId),
    );
    expect(summary.complete).toBe(false);
  });
});

async function harness(lifecycle?: ModelResourceLifecycle) {
  const workspaces = new MemoryWorkspaceRepository();
  await workspaces.save(
    Workspace.create({
      id: workspaceId,
      name: "Workspace",
      createdAt: NOW,
    }),
  );
  await workspaces.save(
    Workspace.create({
      id: otherWorkspaceId,
      name: "Other",
      createdAt: NOW,
    }),
  );
  const modelProfiles = new MemoryModelProfileRepository();
  let ids = 0;
  const application = createModelProfileApplication({
    modelProfiles,
    workspaces,
    clock: { now: () => NOW },
    ids: {
      createId() {
        ids += 1;
        return `id-${String(ids)}`;
      },
    },
    lifecycle,
  });
  const profile = await application.createModelProfile.execute(
    fakeControlPlaneScope(workspaceId),
    {
      workspaceId,
      key: "primary",
      name: "Primary",
    },
  );
  return {
    application,
    modelProfileId: profile.id as ModelProfileId,
  };
}
