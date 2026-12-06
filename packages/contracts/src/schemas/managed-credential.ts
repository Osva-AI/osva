import { z } from "zod";

import { modelProviderSchema } from "./model-gateway.js";
import {
  managedCredentialIdSchema,
  managedCredentialVersionIdSchema,
  workspaceIdSchema,
} from "./ids.js";
import { utcIso8601TimestampSchema } from "./utc-instant.js";
import {
  MANAGED_CREDENTIAL_IDEMPOTENCY_KEY_MAX_LENGTH,
  MANAGED_CREDENTIAL_NAME_MAX_LENGTH,
  MANAGED_CREDENTIAL_PURPOSES,
  MANAGED_CREDENTIAL_SECRET_MAX_LENGTH,
  MANAGED_CREDENTIAL_STATUSES,
} from "../managed-credential.js";

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(MANAGED_CREDENTIAL_IDEMPOTENCY_KEY_MAX_LENGTH);

export const createManagedCredentialRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(MANAGED_CREDENTIAL_NAME_MAX_LENGTH),
  purpose: z.literal(MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY),
  provider: modelProviderSchema,
  secret: z.string().min(1).max(MANAGED_CREDENTIAL_SECRET_MAX_LENGTH),
  allowsCustomEndpoints: z.boolean().optional(),
  approvedCustomEndpoint: z.string().trim().min(1).max(2048).optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const rotateManagedCredentialRequestSchema = z.strictObject({
  secret: z.string().min(1).max(MANAGED_CREDENTIAL_SECRET_MAX_LENGTH),
  allowsCustomEndpoints: z.boolean().optional(),
  approvedCustomEndpoint: z.string().trim().min(1).max(2048).optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const managedCredentialLifecycleRequestSchema = z.strictObject({});

export const managedCredentialMetadataSchema = z.strictObject({
  id: managedCredentialIdSchema,
  workspaceId: workspaceIdSchema,
  name: z.string().min(1),
  purpose: z.literal(MANAGED_CREDENTIAL_PURPOSES.PROVIDER_API_KEY),
  provider: modelProviderSchema,
  status: z.enum([
    MANAGED_CREDENTIAL_STATUSES.ACTIVE,
    MANAGED_CREDENTIAL_STATUSES.DISABLED,
    MANAGED_CREDENTIAL_STATUSES.REVOKED,
  ]),
  allowsCustomEndpoints: z.boolean(),
  currentVersion: z.int().positive(),
  createdAt: utcIso8601TimestampSchema,
  updatedAt: utcIso8601TimestampSchema,
  disabledAt: utcIso8601TimestampSchema.optional(),
  revokedAt: utcIso8601TimestampSchema.optional(),
});

export const managedCredentialVersionMetadataSchema = z.strictObject({
  id: managedCredentialVersionIdSchema,
  credentialId: managedCredentialIdSchema,
  version: z.int().positive(),
  status: z.enum(["ACTIVE", "REVOKED"]),
  approvedCustomEndpoint: z.string().min(1).optional(),
  encryptionFormatVersion: z.int().positive(),
  keyId: z.string().min(1),
  createdAt: utcIso8601TimestampSchema,
  revokedAt: utcIso8601TimestampSchema.optional(),
});

export const managedCredentialResourceSchema = z.strictObject({
  credential: managedCredentialMetadataSchema,
  versions: z.array(managedCredentialVersionMetadataSchema),
});

export const managedCredentialListResourceSchema = z.strictObject({
  credentials: z.array(managedCredentialMetadataSchema),
});

export const managedCredentialCreatedResourceSchema = z.strictObject({
  credential: managedCredentialMetadataSchema,
  version: managedCredentialVersionMetadataSchema,
});
