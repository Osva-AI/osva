import type {
  ManagedCredentialId,
  SecurityAuditEventId,
  SecurityAuditEventType,
  UserId,
  WorkspaceId,
} from "@osva-ai/contracts";
import { SECURITY_AUDIT_EVENT_TYPES } from "@osva-ai/contracts";

import { SecurityAuditEvent } from "./security-audit-event.js";

export function buildManagedCredentialAuditEvent(input: {
  readonly id: SecurityAuditEventId;
  readonly eventType: SecurityAuditEventType;
  readonly occurredAt: Date;
  readonly workspaceId: WorkspaceId;
  readonly actorUserId?: UserId;
  readonly actorSubjectId: string;
  readonly credentialId?: ManagedCredentialId;
  readonly credentialVersionId?: string;
  readonly reason?: string;
  readonly action?: string;
}): SecurityAuditEvent {
  return SecurityAuditEvent.create({
    id: input.id,
    eventType: input.eventType,
    occurredAt: input.occurredAt,
    workspaceId: input.workspaceId,
    actorUserId: input.actorUserId,
    details: {
      subjectId: input.actorSubjectId,
      ...(input.credentialId === undefined
        ? {}
        : { credentialId: input.credentialId }),
      ...(input.credentialVersionId === undefined
        ? {}
        : { credentialVersionId: input.credentialVersionId }),
      ...(input.action === undefined ? {} : { action: input.action }),
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    },
  });
}

export const MANAGED_CREDENTIAL_AUDIT = {
  created: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_CREATED,
  versionCreated: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_VERSION_CREATED,
  versionRevoked: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_VERSION_REVOKED,
  disabled: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_DISABLED,
  revoked: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_REVOKED,
  enabled: SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_ENABLED,
  authorizationDenied:
    SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_AUTHORIZATION_DENIED,
  resolutionDenied:
    SECURITY_AUDIT_EVENT_TYPES.MANAGED_CREDENTIAL_RESOLUTION_DENIED,
} as const;
