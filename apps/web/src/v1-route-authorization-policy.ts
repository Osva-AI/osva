import {
  AUTHORIZATION_ACTIONS,
  type AuthorizationAction,
} from "@osva-ai/contracts";

export const V1_ADMIN_ROUTE_KEYS = new Set<string>([
  "POST /v1/connectors",
  "PATCH /v1/connectors/*",
  "POST /v1/connectors/*/versions",
  "POST /v1/connectors/import-mcp-tools",
  "GET /v1/api-keys",
  "POST /v1/api-keys",
  "POST /v1/api-keys/*/revoke",
  "POST /v1/inference-budget-policies",
  "POST /v1/inference-budget-policies/*/versions",
  "POST /v1/workspace-inference-budget/activate",
  "POST /v1/workspace-inference-budget/disable",
  "POST /v1/managed-credentials/*/disable",
  "POST /v1/managed-credentials/*/revoke",
  "POST /v1/managed-credentials/*/versions/*/revoke",
  "POST /v1/managed-credentials/*/enable",
  "DELETE /v1/model-profiles/*",
  "DELETE /v1/model-provider-connections/*",
]);

export const V1_EXECUTE_ROUTE_KEYS = new Set<string>([
  "POST /v1/runs",
  "POST /v1/runs/*/resume",
  "POST /v1/workflow-runs",
  "POST /v1/evaluation-runs",
  "POST /v1/evaluation-comparisons",
  "POST /v1/workflow-events",
  "POST /v1/connectors/*/versions/*/discover",
  "POST /v1/model-provider-connections/*/versions/*/test",
  "POST /v1/runs/*/attempts/*/evaluations",
  "POST /v1/approval-requests/*/decision",
  "POST /v1/office/assignments/*/launch",
  "POST /v1/office/assignments/*/cancel",
  "POST /v1/knowledge/retrieve",
  /** M20.3 — cost-bearing model inference; not publication or execution. */
  "POST /v1/builder/proposals/generate",
  /** M20.5 — cost-bearing refinement inference; not publication or execution. */
  "POST /v1/builder/proposals/refine",
  "POST /v1/batch-inference-jobs",
  "POST /v1/batch-inference-jobs/*/cancel",
  "POST /v1/inference-routing-policies",
  "POST /v1/inference-routing-policies/*/versions",
  "POST /v1/inference-routing-policies/activate",
]);

/** POST routes that remain catalog/read validation only (no side effects). */
export const V1_READ_POST_ROUTE_KEYS = new Set<string>([
  "POST /v1/builder/proposals/validate",
]);

export function inferV1RouteAuthorizationAction(
  method: string,
  structuralRouteKey: string,
): AuthorizationAction {
  if (V1_ADMIN_ROUTE_KEYS.has(structuralRouteKey)) {
    return AUTHORIZATION_ACTIONS.ADMIN;
  }
  if (V1_READ_POST_ROUTE_KEYS.has(structuralRouteKey)) {
    return AUTHORIZATION_ACTIONS.READ;
  }
  if (V1_EXECUTE_ROUTE_KEYS.has(structuralRouteKey)) {
    return AUTHORIZATION_ACTIONS.EXECUTE;
  }
  if (method === "POST" || method === "PATCH") {
    return AUTHORIZATION_ACTIONS.WRITE;
  }
  return AUTHORIZATION_ACTIONS.READ;
}
