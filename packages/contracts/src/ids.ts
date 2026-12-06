declare const osvaIdBrand: unique symbol;

export type OsvaId<Name extends string> = string & {
  readonly [osvaIdBrand]: Name;
};

export type WorkspaceId = OsvaId<"WorkspaceId">;
export type AgentId = OsvaId<"AgentId">;
export type AgentVersionId = OsvaId<"AgentVersionId">;
export type DeploymentId = OsvaId<"DeploymentId">;
export type RunId = OsvaId<"RunId">;
export type RunAttemptId = OsvaId<"RunAttemptId">;
export type RunStepId = OsvaId<"RunStepId">;
export type ScheduleId = OsvaId<"ScheduleId">;
export type ScheduleOccurrenceId = OsvaId<"ScheduleOccurrenceId">;
export type WorkflowId = OsvaId<"WorkflowId">;
export type WorkflowVersionId = OsvaId<"WorkflowVersionId">;
export type WorkflowRunId = OsvaId<"WorkflowRunId">;
export type WorkflowNodeRunId = OsvaId<"WorkflowNodeRunId">;
export type ApprovalRequestId = OsvaId<"ApprovalRequestId">;
export type WorkflowEventId = OsvaId<"WorkflowEventId">;
export type ToolId = OsvaId<"ToolId">;
export type ToolVersionId = OsvaId<"ToolVersionId">;
export type ConnectorId = OsvaId<"ConnectorId">;
export type ConnectorVersionId = OsvaId<"ConnectorVersionId">;
export type ModelProfileId = OsvaId<"ModelProfileId">;
export type ModelProfileVersionId = OsvaId<"ModelProfileVersionId">;
export type ModelProviderConnectionId = OsvaId<"ModelProviderConnectionId">;
export type ModelProviderConnectionVersionId =
  OsvaId<"ModelProviderConnectionVersionId">;
export type ManagedCredentialId = OsvaId<"ManagedCredentialId">;
export type ManagedCredentialVersionId = OsvaId<"ManagedCredentialVersionId">;
export type EvaluationId = OsvaId<"EvaluationId">;
export type MemoryNamespaceId = OsvaId<"MemoryNamespaceId">;
export type EvaluationSuiteId = OsvaId<"EvaluationSuiteId">;
export type EvaluationSuiteVersionId = OsvaId<"EvaluationSuiteVersionId">;
export type EvaluationCaseId = OsvaId<"EvaluationCaseId">;
export type EvaluationRunId = OsvaId<"EvaluationRunId">;
export type EvaluationCaseResultId = OsvaId<"EvaluationCaseResultId">;
export type EvaluationJudgeTaskId = OsvaId<"EvaluationJudgeTaskId">;
export type EvaluationComparisonId = OsvaId<"EvaluationComparisonId">;
export type EvaluationComparisonPairwiseTaskId =
  OsvaId<"EvaluationComparisonPairwiseTaskId">;
export type EvaluationComparisonHumanReviewRevisionId =
  OsvaId<"EvaluationComparisonHumanReviewRevisionId">;
export type BatchInferenceJobId = OsvaId<"BatchInferenceJobId">;
export type BatchInferenceItemId = OsvaId<"BatchInferenceItemId">;
export type InferenceRoutingPolicyId = OsvaId<"InferenceRoutingPolicyId">;
export type InferenceRoutingPolicyVersionId =
  OsvaId<"InferenceRoutingPolicyVersionId">;
export type InferenceRoutingDecisionId = OsvaId<"InferenceRoutingDecisionId">;
export type InferenceInvocationId = OsvaId<"InferenceInvocationId">;
export type InferenceBudgetPolicyId = OsvaId<"InferenceBudgetPolicyId">;
export type InferenceBudgetPolicyVersionId =
  OsvaId<"InferenceBudgetPolicyVersionId">;
export type InferenceBudgetReservationId =
  OsvaId<"InferenceBudgetReservationId">;
export type ArtifactId = OsvaId<"ArtifactId">;
export type EventId = OsvaId<"EventId">;
export type OfficeWorkerId = OsvaId<"OfficeWorkerId">;
export type RoleId = OsvaId<"RoleId">;
export type TeamId = OsvaId<"TeamId">;
export type GoalId = OsvaId<"GoalId">;
export type AssignmentId = OsvaId<"AssignmentId">;
export type OfficeThreadId = OsvaId<"OfficeThreadId">;
export type OfficeMessageId = OsvaId<"OfficeMessageId">;
export type KnowledgeSourceId = OsvaId<"KnowledgeSourceId">;
export type KnowledgeIndexId = OsvaId<"KnowledgeIndexId">;
export type KnowledgeChunkId = OsvaId<"KnowledgeChunkId">;
export type ApiKeyId = OsvaId<"ApiKeyId">;
export type OrganizationId = OsvaId<"OrganizationId">;
export type UserId = OsvaId<"UserId">;
export type OrganizationMembershipId = OsvaId<"OrganizationMembershipId">;
export type WorkspaceMembershipId = OsvaId<"WorkspaceMembershipId">;
export type SecurityAuditEventId = OsvaId<"SecurityAuditEventId">;
