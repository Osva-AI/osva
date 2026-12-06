import { z } from "zod";

import {
  MANAGED_SECRET_REFERENCE_KEY,
  SECRET_REFERENCE_SOURCES,
} from "../secret-reference.js";

export const SECRET_REFERENCE_KEY_MAX_LENGTH = 128;

export const secretReferenceSchema = z
  .strictObject({
    key: z.string().min(1).max(SECRET_REFERENCE_KEY_MAX_LENGTH),
    source: z
      .enum([
        SECRET_REFERENCE_SOURCES.ENVIRONMENT,
        SECRET_REFERENCE_SOURCES.MANAGED,
      ])
      .optional(),
    credentialId: z.string().min(1).max(128).optional(),
    credentialVersionId: z.string().min(1).max(128).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.source === SECRET_REFERENCE_SOURCES.MANAGED) {
      if (value.key !== MANAGED_SECRET_REFERENCE_KEY) {
        ctx.addIssue({
          code: "custom",
          message: "Managed secret references must use the managed key marker.",
        });
      }
      if (
        value.credentialId === undefined ||
        value.credentialVersionId === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Managed secret references require a credential version.",
        });
      }
      return;
    }

    if (
      value.credentialId !== undefined ||
      value.credentialVersionId !== undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "Environment secret references cannot include managed credential identifiers.",
      });
    }
  });
