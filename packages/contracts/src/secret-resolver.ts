import type { SecretReference } from "./secret-reference.js";

export type { SecretReference } from "./secret-reference.js";

export interface SecretResolutionContext {
  readonly workspaceId: string;
  readonly purpose: "MODEL_PROVIDER" | "CONNECTOR" | "RUNTIME";
  readonly provider?: string;
}

export interface SecretResolver {
  resolve(
    secretReference: SecretReference,
    context?: SecretResolutionContext,
  ): Promise<string>;
}
