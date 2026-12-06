import { z } from "zod";

import {
  modelProfileIdSchema,
  modelProfileVersionIdSchema,
  modelProviderConnectionVersionIdSchema,
  workspaceIdSchema,
} from "./ids.js";
import {
  modelProviderModelIdSchema,
  modelProviderSchema,
} from "./model-gateway.js";
import { modelProfileVersionPricingSchema } from "./model-pricing.js";
import { utcIso8601TimestampSchema } from "./utc-instant.js";

export const createModelProfileRequestSchema = z.strictObject({
  key: z.string().min(1),
  name: z.string().min(1),
});

export const updateModelProfileRequestSchema = z.strictObject({
  name: z.string().min(1),
});

export const createModelProfileVersionRequestSchema = z.strictObject({
  provider: modelProviderSchema,
  model: modelProviderModelIdSchema,
  pricing: modelProfileVersionPricingSchema.optional(),
  modelProviderConnectionVersionId:
    modelProviderConnectionVersionIdSchema.optional(),
});

export const modelResourceLifecycleStatusSchema = z.enum([
  "ACTIVE",
  "ARCHIVED",
]);

export const modelResourceDependencyKindSchema = z.enum([
  "agent",
  "workflow",
  "builder_publication",
  "run",
  "run_step",
  "batch_inference_job",
  "inference_budget_reservation",
  "evaluation_case",
  "inference_routing_policy",
  "inference_routing_decision",
  "evaluation_record",
  "model_profile",
]);

export const modelResourceDependencySampleSchema = z.strictObject({
  kind: modelResourceDependencyKindSchema,
  usage: z.enum(["current", "historical"]),
  id: z.string().min(1),
  label: z.string().min(1).optional(),
});

export const modelResourceRetainedCredentialSchema = z.strictObject({
  credentialId: z.string().min(1),
  credentialVersionIds: z.array(z.string().min(1)),
  unusedAfterDeletion: z.boolean(),
});

export const modelResourceDependencyReportSchema = z.strictObject({
  complete: z.literal(true),
  currentCount: z.number().int().nonnegative(),
  historicalCount: z.number().int().nonnegative(),
  deletable: z.boolean(),
  samples: z.array(modelResourceDependencySampleSchema),
  retainedCredentials: z.array(modelResourceRetainedCredentialSchema),
});

export const modelResourceUsageCountSchema = z.strictObject({
  id: z.string().min(1),
  currentCount: z.number().int().nonnegative(),
  historicalCount: z.number().int().nonnegative(),
});

export const modelResourceUsageSummarySchema = z.strictObject({
  complete: z.boolean(),
  modelProfiles: z.array(modelResourceUsageCountSchema),
  modelProviderConnections: z.array(modelResourceUsageCountSchema),
});

export const modelProfileResourceSchema = z.strictObject({
  id: modelProfileIdSchema,
  workspaceId: workspaceIdSchema,
  key: z.string().min(1),
  name: z.string().min(1),
  status: modelResourceLifecycleStatusSchema,
  archivedAt: utcIso8601TimestampSchema.optional(),
  createdAt: utcIso8601TimestampSchema,
});

export const modelConnectivityVerificationOutcomeSchema = z.enum([
  "TESTING",
  "READY",
  "FAILED",
]);

export const modelConnectivityVerificationDiagnosticsSchema = z.strictObject({
  summary: z.string().min(1).optional(),
  providerCode: z.string().min(1).optional(),
});

export const modelProfileVersionVerificationResourceSchema = z.strictObject({
  outcome: modelConnectivityVerificationOutcomeSchema,
  checkedAt: utcIso8601TimestampSchema,
  lastSuccessAt: utcIso8601TimestampSchema.optional(),
  failureCode: z.string().min(1).optional(),
  diagnostics: modelConnectivityVerificationDiagnosticsSchema.optional(),
  bindingConnectionVersionId: modelProviderConnectionVersionIdSchema,
  bindingCredentialVersionId: z.string().min(1).optional(),
  appliesToCurrentBinding: z.boolean(),
  credentialUsable: z.boolean(),
});

export const modelProfileVersionResourceSchema = z.strictObject({
  id: modelProfileVersionIdSchema,
  modelProfileId: modelProfileIdSchema,
  version: z.int().positive(),
  provider: modelProviderSchema,
  model: modelProviderModelIdSchema,
  pricing: modelProfileVersionPricingSchema.optional(),
  modelProviderConnectionVersionId:
    modelProviderConnectionVersionIdSchema.optional(),
  createdAt: utcIso8601TimestampSchema,
  verification: modelProfileVersionVerificationResourceSchema.optional(),
});

export const modelProfileListResourceSchema = z.strictObject({
  modelProfiles: z.array(modelProfileResourceSchema),
});

export const modelProfileVersionListResourceSchema = z.strictObject({
  versions: z.array(modelProfileVersionResourceSchema),
});
