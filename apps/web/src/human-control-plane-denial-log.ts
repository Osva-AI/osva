import { logEvent } from "./log.js";

export type HumanControlPlaneDenialReason =
  | "untrusted_origin"
  | "human_route_access_unknown"
  | "human_route_class_denied"
  | "human_route_permission_unconfigured"
  | "human_workspace_permission_denied"
  | "workspace_membership_denied";

export function logHumanControlPlaneDenial(fields: {
  readonly requestId: string;
  readonly method: string;
  readonly pathname: string;
  readonly reason: HumanControlPlaneDenialReason;
  readonly requiredPermission?: string | null;
  readonly effectiveRole?: string;
}): void {
  logEvent("human.control_plane.denied", {
    requestId: fields.requestId,
    method: fields.method,
    pathname: fields.pathname,
    reason: fields.reason,
    ...(fields.requiredPermission !== undefined &&
    fields.requiredPermission !== null
      ? { requiredPermission: fields.requiredPermission }
      : {}),
    ...(fields.effectiveRole !== undefined
      ? { effectiveRole: fields.effectiveRole }
      : {}),
  });
}
