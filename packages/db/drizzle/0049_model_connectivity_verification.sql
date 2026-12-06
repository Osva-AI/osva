CREATE TABLE "model_profile_version_verifications" (
	"model_profile_version_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"outcome" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_code" text,
	"diagnostics_json" jsonb,
	"binding_connection_version_id" text NOT NULL,
	"binding_credential_version_id" text,
	"attempt_id" text NOT NULL,
	CONSTRAINT "model_profile_version_verifications_outcome_check" CHECK ("outcome" in ('TESTING', 'READY', 'FAILED'))
);
--> statement-breakpoint
ALTER TABLE "model_profile_version_verifications" ADD CONSTRAINT "model_profile_version_verifications_model_profile_version_id_model_profile_versions_id_fk" FOREIGN KEY ("model_profile_version_id") REFERENCES "public"."model_profile_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_profile_version_verifications" ADD CONSTRAINT "model_profile_version_verifications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "model_profile_version_verifications_workspace_id_idx" ON "model_profile_version_verifications" USING btree ("workspace_id");
--> statement-breakpoint
CREATE TABLE "model_provider_connection_version_verifications" (
	"connection_version_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_code" text,
	"diagnostics_json" jsonb,
	"binding_credential_version_id" text,
	"tested_model" text,
	"attempt_id" text NOT NULL,
	CONSTRAINT "model_provider_connection_version_verifications_outcome_check" CHECK ("outcome" in ('TESTING', 'READY', 'FAILED')),
	CONSTRAINT "model_provider_connection_version_verifications_kind_check" CHECK ("kind" in ('ACCOUNT', 'INFERENCE'))
);
--> statement-breakpoint
ALTER TABLE "model_provider_connection_version_verifications" ADD CONSTRAINT "model_provider_connection_version_verifications_connection_version_id_model_provider_connection_versions_id_fk" FOREIGN KEY ("connection_version_id") REFERENCES "public"."model_provider_connection_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_provider_connection_version_verifications" ADD CONSTRAINT "model_provider_connection_version_verifications_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "model_provider_connection_version_verifications_workspace_id_idx" ON "model_provider_connection_version_verifications" USING btree ("workspace_id");