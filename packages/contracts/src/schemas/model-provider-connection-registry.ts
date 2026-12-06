import { z } from "zod";

import {
  modelProviderConnectionIdSchema,
  modelProviderConnectionVersionIdSchema,
  modelProfileVersionIdSchema,
  workspaceIdSchema,
} from "./ids.js";
import { modelProviderSchema } from "./model-gateway.js";
import { secretReferenceSchema } from "./secret-reference.js";
import { utcIso8601TimestampSchema } from "./utc-instant.js";
import {
  modelConnectivityVerificationDiagnosticsSchema,
  modelConnectivityVerificationOutcomeSchema,
} from "./model-profile-registry.js";
import { ANTHROPIC_PROVIDER_WORKSPACE_ID_PATTERN } from "../model-provider-connection.js";
import { isAllowedRemoteRuntimeEndpoint } from "../remote-runtime.js";

export const modelProviderConnectionEndpointSchema = z.strictObject({
  baseUrl: z.string().min(1).refine(isAllowedRemoteRuntimeEndpoint, {
    message:
      "endpoint.baseUrl must be a valid http(s) URL without credentials.",
  }),
  allowPrivateNetworks: z.boolean().optional(),
  authorizeCredentialUse: z.boolean().optional(),
  anthropicWorkspaceId: z
    .string()
    .min(1)
    .refine(
      (value) => ANTHROPIC_PROVIDER_WORKSPACE_ID_PATTERN.test(value.trim()),
      {
        message:
          "endpoint.anthropicWorkspaceId must be a valid Anthropic workspace id (wrkspc_…).",
      },
    )
    .optional(),
});

export const createModelProviderConnectionRequestSchema = z.strictObject({
  key: z.string().min(1),
  name: z.string().min(1),
  provider: modelProviderSchema,
});

export const updateModelProviderConnectionRequestSchema = z.strictObject({
  name: z.string().min(1),
});

export const createModelProviderConnectionVersionRequestSchema = z.strictObject(
  {
    endpoint: modelProviderConnectionEndpointSchema.optional(),
    credentialRef: secretReferenceSchema.optional(),
  },
);

export const publicModelProviderCredentialSchema = z.strictObject({
  configured: z.literal(true),
  source: z.literal("managed").optional(),
  credentialId: z.string().min(1).optional(),
  credentialVersionId: z.string().min(1).optional(),
});

export const modelProviderConnectionResourceSchema = z.strictObject({
  id: modelProviderConnectionIdSchema,
  workspaceId: workspaceIdSchema,
  key: z.string().min(1),
  name: z.string().min(1),
  provider: modelProviderSchema,
  status: z.enum(["ACTIVE", "ARCHIVED"]),
  archivedAt: utcIso8601TimestampSchema.optional(),
  createdAt: utcIso8601TimestampSchema,
  updatedAt: utcIso8601TimestampSchema,
});

export const modelProviderConnectionVersionVerificationResourceSchema =
  z.strictObject({
    kind: z.enum(["ACCOUNT", "INFERENCE"]),
    outcome: modelConnectivityVerificationOutcomeSchema,
    checkedAt: utcIso8601TimestampSchema,
    lastSuccessAt: utcIso8601TimestampSchema.optional(),
    failureCode: z.string().min(1).optional(),
    diagnostics: modelConnectivityVerificationDiagnosticsSchema.optional(),
    bindingCredentialVersionId: z.string().min(1).optional(),
    testedModel: z.string().min(1).optional(),
    credentialUsable: z.boolean(),
  });

export const modelProviderConnectionVersionResourceSchema = z.strictObject({
  id: modelProviderConnectionVersionIdSchema,
  connectionId: modelProviderConnectionIdSchema,
  version: z.int().positive(),
  provider: modelProviderSchema,
  endpoint: modelProviderConnectionEndpointSchema.optional(),
  credential: publicModelProviderCredentialSchema.optional(),
  createdAt: utcIso8601TimestampSchema,
  verification:
    modelProviderConnectionVersionVerificationResourceSchema.optional(),
});

export const modelProviderConnectionListResourceSchema = z.strictObject({
  connections: z.array(modelProviderConnectionResourceSchema),
});

export const modelProviderConnectionVersionListResourceSchema = z.strictObject({
  versions: z.array(modelProviderConnectionVersionResourceSchema),
});

export const modelProviderConnectionTestRequestSchema = z
  .strictObject({
    model: z.string().min(1).optional(),
    modelProfileVersionId: modelProfileVersionIdSchema.optional(),
  })
  .refine(
    (value) =>
      value.model !== undefined || value.modelProfileVersionId !== undefined,
    {
      message: "Either model or modelProfileVersionId is required.",
    },
  );

export const discoveredProviderModelSchema = z.strictObject({
  id: z.string().min(1).max(256),
  displayName: z.string().min(1).max(256).optional(),
  capabilities: z
    .array(z.enum(["generate_text"]))
    .max(4)
    .optional(),
});

export const providerModelCatalogSchema = z.strictObject({
  provider: modelProviderSchema,
  models: z.array(discoveredProviderModelSchema).max(200),
  truncated: z.boolean(),
  catalogVerified: z.literal(true),
  inferenceVerified: z.literal(false),
  fetchedAt: utcIso8601TimestampSchema,
});

export const modelProviderConnectionTestResourceSchema = z.strictObject({
  status: z.enum(["READY", "FAILED"]),
  checkedAt: utcIso8601TimestampSchema,
  code: z.string().min(1).optional(),
});
