ALTER TABLE "model_profiles" ADD COLUMN "status" text DEFAULT 'ACTIVE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD CONSTRAINT "model_profiles_status_check" CHECK ("status" in ('ACTIVE', 'ARCHIVED'));
--> statement-breakpoint
ALTER TABLE "model_provider_connections" ADD COLUMN "status" text DEFAULT 'ACTIVE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "model_provider_connections" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "model_provider_connections" ADD CONSTRAINT "model_provider_connections_status_check" CHECK ("status" in ('ACTIVE', 'ARCHIVED'));
