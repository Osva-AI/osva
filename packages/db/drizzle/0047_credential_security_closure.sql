ALTER TABLE "managed_credential_versions" ADD COLUMN "status" text DEFAULT 'ACTIVE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "managed_credential_versions" ADD COLUMN "revoked_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "managed_credential_versions" ADD COLUMN "approved_custom_endpoint" text;
--> statement-breakpoint
ALTER TABLE "managed_credential_versions" ADD CONSTRAINT "managed_credential_versions_status_check" CHECK ("status" in ('ACTIVE', 'REVOKED'));
