import type {
  SecurityAuditEventId,
  SecurityAuditEventType,
  UserId,
  WorkspaceId,
} from "@osva-ai/contracts";

import type { ControlPlaneScope } from "./control-plane.js";
import { controlPlaneAuditActor } from "./control-plane.js";
import { SecurityAuditEvent } from "./security-audit-event.js";

export function buildModelResourceAuditEvent(input: {
  readonly id: SecurityAuditEventId;
  readonly eventType: SecurityAuditEventType;
  readonly occurredAt: Date;
  readonly scope: ControlPlaneScope;
  readonly resourceKind: "model_profile" | "model_provider_connection";
  readonly resourceId: string;
  readonly name: string;
  readonly action: string;
}): SecurityAuditEvent {
  const actor = controlPlaneAuditActor(input.scope);
  return SecurityAuditEvent.create({
    id: input.id,
    eventType: input.eventType,
    occurredAt: input.occurredAt,
    workspaceId: actor.workspaceId as WorkspaceId,
    actorUserId: actor.actorUserId as UserId | undefined,
    details: {
      subjectId: actor.subjectId,
      resourceKind: input.resourceKind,
      resourceId: input.resourceId,
      name: input.name,
      action: input.action,
    },
  });
}
