import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { sqlTextInList } from "./sql.js";
import { workspaces } from "./workspaces.js";

const bytea = customType<{ data: Buffer; driverData: Buffer | string }>({
  dataType() {
    return "bytea";
  },
  fromDriver(value) {
    if (Buffer.isBuffer(value)) {
      return value;
    }
    if (typeof value === "string" && value.startsWith("\\x")) {
      return Buffer.from(value.slice(2), "hex");
    }
    return Buffer.from(value);
  },
});

export const MANAGED_CREDENTIAL_PURPOSE_VALUES = ["PROVIDER_API_KEY"] as const;
export const MANAGED_CREDENTIAL_STATUS_VALUES = [
  "ACTIVE",
  "DISABLED",
  "REVOKED",
] as const;
export const MANAGED_CREDENTIAL_VERSION_STATUS_VALUES = [
  "ACTIVE",
  "REVOKED",
] as const;

export const managedCredentials = pgTable(
  "managed_credentials",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    name: text("name").notNull(),
    purpose: text("purpose").notNull(),
    provider: text("provider").notNull(),
    status: text("status").notNull(),
    allowsCustomEndpoints: boolean("allows_custom_endpoints").notNull(),
    currentVersion: integer("current_version").notNull(),
    idempotencyKey: text("idempotency_key"),
    idempotencyFingerprint: bytea("idempotency_fingerprint"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    disabledAt: timestamp("disabled_at", {
      withTimezone: true,
      mode: "date",
    }),
    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdBySubject: text("created_by_subject"),
  },
  (table) => [
    unique("managed_credentials_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    unique("managed_credentials_workspace_name_unique").on(
      table.workspaceId,
      table.name,
    ),
    uniqueIndex("managed_credentials_workspace_idempotency_unique")
      .on(table.workspaceId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      "managed_credentials_purpose_check",
      sql`${table.purpose} in (${sqlTextInList(MANAGED_CREDENTIAL_PURPOSE_VALUES)})`,
    ),
    check(
      "managed_credentials_status_check",
      sql`${table.status} in (${sqlTextInList(MANAGED_CREDENTIAL_STATUS_VALUES)})`,
    ),
    check(
      "managed_credentials_current_version_positive",
      sql`${table.currentVersion} > 0`,
    ),
  ],
);

export const managedCredentialVersions = pgTable(
  "managed_credential_versions",
  {
    id: text("id").primaryKey(),
    credentialId: text("credential_id")
      .notNull()
      .references(() => managedCredentials.id),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    version: integer("version").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    approvedCustomEndpoint: text("approved_custom_endpoint"),
    purpose: text("purpose").notNull(),
    provider: text("provider").notNull(),
    encryptionFormatVersion: integer("encryption_format_version").notNull(),
    keyId: text("key_id").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    nonce: bytea("nonce").notNull(),
    authTag: bytea("auth_tag").notNull(),
    idempotencyKey: text("idempotency_key"),
    idempotencyFingerprint: bytea("idempotency_fingerprint"),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdBySubject: text("created_by_subject"),
  },
  (table) => [
    unique("managed_credential_versions_credential_version_unique").on(
      table.credentialId,
      table.version,
    ),
    unique("managed_credential_versions_credential_id_unique").on(
      table.credentialId,
      table.id,
    ),
    uniqueIndex("managed_credential_versions_idempotency_unique")
      .on(table.credentialId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    uniqueIndex("managed_credential_versions_key_nonce_unique").on(
      table.keyId,
      table.nonce,
    ),
    check(
      "managed_credential_versions_version_positive",
      sql`${table.version} > 0`,
    ),
    check(
      "managed_credential_versions_format_v1",
      sql`${table.encryptionFormatVersion} = 1`,
    ),
    check(
      "managed_credential_versions_nonce_len",
      sql`octet_length(${table.nonce}) = 12`,
    ),
    check(
      "managed_credential_versions_tag_len",
      sql`octet_length(${table.authTag}) = 16`,
    ),
    check(
      "managed_credential_versions_purpose_check",
      sql`${table.purpose} in (${sqlTextInList(MANAGED_CREDENTIAL_PURPOSE_VALUES)})`,
    ),
    check(
      "managed_credential_versions_status_check",
      sql`${table.status} in (${sqlTextInList(MANAGED_CREDENTIAL_VERSION_STATUS_VALUES)})`,
    ),
  ],
);
