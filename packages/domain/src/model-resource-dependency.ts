export const MODEL_RESOURCE_DEPENDENCY_KINDS = [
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
] as const;

export type ModelResourceDependencyKind =
  (typeof MODEL_RESOURCE_DEPENDENCY_KINDS)[number];

export interface ModelResourceDependencySample {
  readonly kind: ModelResourceDependencyKind;
  readonly usage: "current" | "historical";
  readonly id: string;
  readonly label?: string;
}

export interface ModelResourceRetainedCredential {
  readonly credentialId: string;
  readonly credentialVersionIds: readonly string[];
  readonly unusedAfterDeletion: boolean;
}

export interface ModelResourceDependencyReport {
  readonly complete: true;
  readonly currentCount: number;
  readonly historicalCount: number;
  readonly deletable: boolean;
  readonly samples: readonly ModelResourceDependencySample[];
  readonly retainedCredentials: readonly ModelResourceRetainedCredential[];
}

export interface ModelResourceUsageCount {
  readonly id: string;
  readonly currentCount: number;
  readonly historicalCount: number;
}

export interface ModelResourceUsageSummary {
  readonly complete: boolean;
  readonly modelProfiles: readonly ModelResourceUsageCount[];
  readonly modelProviderConnections: readonly ModelResourceUsageCount[];
}
