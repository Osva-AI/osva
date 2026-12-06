import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

import { modelProfileVersions } from "./model-profile-versions.js";
import { modelProviderConnectionVersions } from "./model-provider-connection-versions.js";
import { workspaces } from "./workspaces.js";

export const modelProfileVersionVerifications = pgTable(
  "model_profile_version_verifications",
  {
    modelProfileVersionId: text("model_profile_version_id")
      .primaryKey()
      .references(() => modelProfileVersions.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    outcome: text("outcome").notNull(),
    checkedAt: timestamp("checked_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lastSuccessAt: timestamp("last_success_at", {
      withTimezone: true,
      mode: "date",
    }),
    failureCode: text("failure_code"),
    diagnosticsJson: jsonb("diagnostics_json"),
    bindingConnectionVersionId: text("binding_connection_version_id").notNull(),
    bindingCredentialVersionId: text("binding_credential_version_id"),
    attemptId: text("attempt_id").notNull(),
  },
  (table) => [
    index("model_profile_version_verifications_workspace_id_idx").on(
      table.workspaceId,
    ),
    check(
      "model_profile_version_verifications_outcome_check",
      sql`${table.outcome} in ('TESTING', 'READY', 'FAILED')`,
    ),
  ],
);

export const modelProviderConnectionVersionVerifications = pgTable(
  "model_provider_connection_version_verifications",
  {
    connectionVersionId: text("connection_version_id")
      .primaryKey()
      .references(() => modelProviderConnectionVersions.id, {
        onDelete: "cascade",
      }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    kind: text("kind").notNull(),
    outcome: text("outcome").notNull(),
    checkedAt: timestamp("checked_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lastSuccessAt: timestamp("last_success_at", {
      withTimezone: true,
      mode: "date",
    }),
    failureCode: text("failure_code"),
    diagnosticsJson: jsonb("diagnostics_json"),
    bindingCredentialVersionId: text("binding_credential_version_id"),
    testedModel: text("tested_model"),
    attemptId: text("attempt_id").notNull(),
  },
  (table) => [
    index(
      "model_provider_connection_version_verifications_workspace_id_idx",
    ).on(table.workspaceId),
    check(
      "model_provider_connection_version_verifications_outcome_check",
      sql`${table.outcome} in ('TESTING', 'READY', 'FAILED')`,
    ),
    check(
      "model_provider_connection_version_verifications_kind_check",
      sql`${table.kind} in ('ACCOUNT', 'INFERENCE')`,
    ),
  ],
);
