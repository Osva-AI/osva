import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { workspaces } from "./workspaces.js";

export const modelProfiles = pgTable(
  "model_profiles",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    key: text("key").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    archivedAt: timestamp("archived_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
  },
  (table) => [
    unique("model_profiles_workspace_id_key_unique").on(
      table.workspaceId,
      table.key,
    ),
    unique("model_profiles_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    check(
      "model_profiles_status_check",
      sql`${table.status} in ('ACTIVE', 'ARCHIVED')`,
    ),
  ],
);
