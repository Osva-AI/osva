CREATE TABLE "managed_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"allows_custom_endpoints" boolean NOT NULL,
	"current_version" integer NOT NULL,
	"idempotency_key" text,
	"idempotency_fingerprint" bytea,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"disabled_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by_subject" text,
	CONSTRAINT "managed_credentials_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "managed_credentials_workspace_name_unique" UNIQUE("workspace_id","name"),
	CONSTRAINT "managed_credentials_purpose_check" CHECK ("purpose" in ('PROVIDER_API_KEY')),
	CONSTRAINT "managed_credentials_status_check" CHECK ("status" in ('ACTIVE','DISABLED','REVOKED')),
	CONSTRAINT "managed_credentials_current_version_positive" CHECK ("current_version" > 0)
);
--> statement-breakpoint
ALTER TABLE "managed_credentials" ADD CONSTRAINT "managed_credentials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "managed_credentials_workspace_idempotency_unique" ON "managed_credentials" USING btree ("workspace_id","idempotency_key") WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE "managed_credential_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"credential_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"version" integer NOT NULL,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"encryption_format_version" integer NOT NULL,
	"key_id" text NOT NULL,
	"ciphertext" bytea NOT NULL,
	"nonce" bytea NOT NULL,
	"auth_tag" bytea NOT NULL,
	"idempotency_key" text,
	"idempotency_fingerprint" bytea,
	"created_at" timestamp with time zone NOT NULL,
	"created_by_subject" text,
	CONSTRAINT "managed_credential_versions_credential_version_unique" UNIQUE("credential_id","version"),
	CONSTRAINT "managed_credential_versions_credential_id_unique" UNIQUE("credential_id","id"),
	CONSTRAINT "managed_credential_versions_version_positive" CHECK ("version" > 0),
	CONSTRAINT "managed_credential_versions_format_v1" CHECK ("encryption_format_version" = 1),
	CONSTRAINT "managed_credential_versions_nonce_len" CHECK (octet_length("nonce") = 12),
	CONSTRAINT "managed_credential_versions_tag_len" CHECK (octet_length("auth_tag") = 16),
	CONSTRAINT "managed_credential_versions_purpose_check" CHECK ("purpose" in ('PROVIDER_API_KEY'))
);
--> statement-breakpoint
ALTER TABLE "managed_credential_versions" ADD CONSTRAINT "managed_credential_versions_credential_id_managed_credentials_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."managed_credentials"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "managed_credential_versions" ADD CONSTRAINT "managed_credential_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "managed_credential_versions_idempotency_unique" ON "managed_credential_versions" USING btree ("credential_id","idempotency_key") WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "managed_credential_versions_key_nonce_unique" ON "managed_credential_versions" USING btree ("key_id","nonce");
