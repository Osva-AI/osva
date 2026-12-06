import type { ModelProfileId, WorkspaceId } from "@osva-ai/contracts";
import { ModelProfile } from "@osva/domain";

import type { modelProfiles } from "../schema/model-profiles.js";
import { toDomainDate } from "./timestamps.js";

type ModelProfileRow = typeof modelProfiles.$inferSelect;

export function modelProfileToRow(profile: ModelProfile) {
  return {
    id: profile.id,
    workspaceId: profile.workspaceId,
    key: profile.key,
    name: profile.name,
    status: profile.status,
    archivedAt: profile.archivedAt ?? null,
    createdAt: profile.createdAt,
  };
}

export function modelProfileFromRow(row: ModelProfileRow): ModelProfile {
  return ModelProfile.create({
    id: row.id as ModelProfileId,
    workspaceId: row.workspaceId as WorkspaceId,
    key: row.key,
    name: row.name,
    status: row.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
    archivedAt:
      row.archivedAt === null || row.archivedAt === undefined
        ? undefined
        : toDomainDate(row.archivedAt),
    createdAt: toDomainDate(row.createdAt),
  });
}
