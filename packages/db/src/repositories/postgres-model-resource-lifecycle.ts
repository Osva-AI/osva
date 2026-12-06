import type {
  ModelProfileId,
  ModelProviderConnectionId,
  WorkspaceId,
} from "@osva-ai/contracts";
import {
  ModelProfileNotFoundError,
  ModelProviderConnectionNotFoundError,
  ModelResourceDeletionBlockedError,
  type DeleteModelProfileInput,
  type DeleteModelProviderConnectionInput,
  type ModelResourceDependencyReport,
  type ModelResourceDependencySample,
  type ModelResourceLifecycle,
  type ModelResourceRetainedCredential,
  type ModelResourceUsageCount,
  type ModelResourceUsageSummary,
} from "@osva/domain";
import { and, eq, sql, type SQL } from "drizzle-orm";

import type { Database } from "../database.js";
import { securityAuditEventToRow } from "../mappers/identity-mapper.js";
import { postgresErrorCode } from "../postgres-errors.js";
import { modelProfileVersions } from "../schema/model-profile-versions.js";
import { modelProfiles } from "../schema/model-profiles.js";
import { modelProviderConnectionVersions } from "../schema/model-provider-connection-versions.js";
import { modelProviderConnections } from "../schema/model-provider-connections.js";
import { securityAuditEvents } from "../schema/security-audit-events.js";
import {
  lockModelResourceReferences,
  type ModelResourceLockExecutor,
} from "./model-resource-locks.js";

const SAMPLE_LIMIT = 8;
const FOREIGN_KEY_VIOLATION = "23503";

type UsageBucket = "current" | "historical";

export class PostgresModelResourceLifecycle implements ModelResourceLifecycle {
  constructor(private readonly database: Database) {}

  async summarize(
    workspaceId: WorkspaceId,
  ): Promise<ModelResourceUsageSummary> {
    return this.database.db.transaction(async (tx) => {
      const profiles = new Map<string, ModelResourceUsageCount>();
      const connections = new Map<string, ModelResourceUsageCount>();
      for (const id of await idList(
        tx,
        sql`select id from model_profiles where workspace_id = ${workspaceId}`,
      )) {
        profiles.set(id, { id, currentCount: 0, historicalCount: 0 });
      }
      for (const id of await idList(
        tx,
        sql`select id from model_provider_connections where workspace_id = ${workspaceId}`,
      )) {
        connections.set(id, { id, currentCount: 0, historicalCount: 0 });
      }

      await addGrouped(
        tx,
        profiles,
        "current",
        agentProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "current",
        workflowProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "current",
        builderProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "current",
        configurationProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "historical",
        runProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "historical",
        runStepProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "historical",
        batchProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "historical",
        budgetProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        profiles,
        "historical",
        historyProfileCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "current",
        profileVersionConnectionCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "current",
        workflowConnectionCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "current",
        builderConnectionCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "current",
        configurationConnectionCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "historical",
        batchConnectionCounts(workspaceId),
      );
      await addGrouped(
        tx,
        connections,
        "historical",
        historyConnectionCounts(workspaceId),
      );

      return {
        complete: true,
        modelProfiles: [...profiles.values()],
        modelProviderConnections: [...connections.values()],
      };
    });
  }

  async inspectModelProfile(
    workspaceId: WorkspaceId,
    modelProfileId: ModelProfileId,
  ): Promise<ModelResourceDependencyReport> {
    return this.database.db.transaction(async (tx) => {
      await requireProfile(tx, workspaceId, modelProfileId);
      return profileReport(tx, workspaceId, modelProfileId);
    });
  }

  async inspectConnection(
    workspaceId: WorkspaceId,
    connectionId: ModelProviderConnectionId,
  ): Promise<ModelResourceDependencyReport> {
    return this.database.db.transaction(async (tx) => {
      await requireConnection(tx, workspaceId, connectionId);
      return connectionReport(tx, workspaceId, connectionId);
    });
  }

  async deleteModelProfile(input: DeleteModelProfileInput): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const profile = await requireProfile(
        tx,
        input.workspaceId,
        input.modelProfileId,
        true,
      );
      const versionIds = await idList(
        tx,
        sql`
          select id from model_profile_versions
          where model_profile_id = ${profile.id}
        `,
      );
      await lockModelResourceReferences(tx, {
        workspaceId: input.workspaceId,
        modelProfileIds: [profile.id],
        modelProfileVersionIds: versionIds,
      });
      const report = await profileReport(
        tx,
        input.workspaceId,
        input.modelProfileId,
      );
      assertDeletable(
        "model_profile",
        input.modelProfileId,
        input.name,
        report,
      );
      if (input.auditEvent !== undefined) {
        await tx
          .insert(securityAuditEvents)
          .values(securityAuditEventToRow(input.auditEvent));
      }
      try {
        await tx
          .delete(modelProfileVersions)
          .where(eq(modelProfileVersions.modelProfileId, input.modelProfileId));
        await tx
          .delete(modelProfiles)
          .where(
            and(
              eq(modelProfiles.id, input.modelProfileId),
              eq(modelProfiles.workspaceId, input.workspaceId),
            ),
          );
      } catch (error) {
        if (postgresErrorCode(error) === FOREIGN_KEY_VIOLATION) {
          throw new ModelResourceDeletionBlockedError(
            "model_profile",
            input.modelProfileId,
            input.name,
            await profileReport(tx, input.workspaceId, input.modelProfileId),
          );
        }
        throw error;
      }
    });
  }

  async deleteConnection(
    input: DeleteModelProviderConnectionInput,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const connection = await requireConnection(
        tx,
        input.workspaceId,
        input.connectionId,
        true,
      );
      const versionIds = await idList(
        tx,
        sql`
          select id from model_provider_connection_versions
          where connection_id = ${connection.id}
        `,
      );
      await lockModelResourceReferences(tx, {
        workspaceId: input.workspaceId,
        connectionIds: [connection.id],
        connectionVersionIds: versionIds,
      });
      const report = await connectionReport(
        tx,
        input.workspaceId,
        input.connectionId,
      );
      assertDeletable(
        "model_provider_connection",
        input.connectionId,
        input.name,
        report,
      );
      if (input.auditEvent !== undefined) {
        await tx
          .insert(securityAuditEvents)
          .values(securityAuditEventToRow(input.auditEvent));
      }
      try {
        await tx
          .delete(modelProviderConnectionVersions)
          .where(
            eq(
              modelProviderConnectionVersions.connectionId,
              input.connectionId,
            ),
          );
        await tx
          .delete(modelProviderConnections)
          .where(
            and(
              eq(modelProviderConnections.id, input.connectionId),
              eq(modelProviderConnections.workspaceId, input.workspaceId),
            ),
          );
      } catch (error) {
        if (postgresErrorCode(error) === FOREIGN_KEY_VIOLATION) {
          throw new ModelResourceDeletionBlockedError(
            "model_provider_connection",
            input.connectionId,
            input.name,
            await connectionReport(tx, input.workspaceId, input.connectionId),
          );
        }
        throw error;
      }
    });
  }
}

async function requireProfile(
  tx: ModelResourceLockExecutor,
  workspaceId: WorkspaceId,
  modelProfileId: ModelProfileId,
  lock = false,
): Promise<{ readonly id: string }> {
  const rows = await queryRows(
    tx,
    lock
      ? sql`
          select id from model_profiles
          where id = ${modelProfileId} and workspace_id = ${workspaceId}
          for update
        `
      : sql`
          select id from model_profiles
          where id = ${modelProfileId} and workspace_id = ${workspaceId}
        `,
  );
  const id = rows[0] === undefined ? undefined : stringField(rows[0], "id");
  if (id === undefined) {
    throw new ModelProfileNotFoundError(modelProfileId);
  }
  return { id };
}

async function requireConnection(
  tx: ModelResourceLockExecutor,
  workspaceId: WorkspaceId,
  connectionId: ModelProviderConnectionId,
  lock = false,
): Promise<{ readonly id: string }> {
  const rows = await queryRows(
    tx,
    lock
      ? sql`
          select id from model_provider_connections
          where id = ${connectionId} and workspace_id = ${workspaceId}
          for update
        `
      : sql`
          select id from model_provider_connections
          where id = ${connectionId} and workspace_id = ${workspaceId}
        `,
  );
  const id = rows[0] === undefined ? undefined : stringField(rows[0], "id");
  if (id === undefined) {
    throw new ModelProviderConnectionNotFoundError(connectionId);
  }
  return { id };
}

function assertDeletable(
  resourceKind: "model_profile" | "model_provider_connection",
  resourceId: string,
  name: string,
  report: ModelResourceDependencyReport,
): void {
  if (!report.deletable) {
    throw new ModelResourceDeletionBlockedError(
      resourceKind,
      resourceId,
      name,
      report,
    );
  }
}

async function profileReport(
  tx: ModelResourceLockExecutor,
  workspaceId: string,
  profileId: string,
): Promise<ModelResourceDependencyReport> {
  const current = await countOf(tx, agentProfileCount(profileId));
  const workflow = await countOf(tx, workflowProfileCount(profileId));
  const builder = await countOf(tx, builderProfileCount(profileId));
  const configuration = await countOf(tx, configurationProfileCount(profileId));
  const runs = await countOf(tx, runProfileCount(profileId));
  const steps = await countOf(tx, runStepProfileCount(profileId));
  const batches = await countOf(tx, batchProfileCount(profileId));
  const budgets = await countOf(tx, budgetProfileCount(profileId));
  const history = await countOf(tx, historyProfileCount(profileId));
  const samples = [
    ...(await samplesOf(
      tx,
      "agent",
      "current",
      agentProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "workflow",
      "current",
      workflowProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "builder_publication",
      "current",
      builderProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesWithKind(
      tx,
      "current",
      configurationProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "run",
      "historical",
      runProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "run_step",
      "historical",
      runStepProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "batch_inference_job",
      "historical",
      batchProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesOf(
      tx,
      "inference_budget_reservation",
      "historical",
      budgetProfileSamples(workspaceId, profileId),
    )),
    ...(await samplesWithKind(
      tx,
      "historical",
      historyProfileSamples(workspaceId, profileId),
    )),
  ];
  const currentCount = current + workflow + builder + configuration;
  const historicalCount = runs + steps + batches + budgets + history;
  return reportOf(currentCount, historicalCount, samples, []);
}

async function connectionReport(
  tx: ModelResourceLockExecutor,
  workspaceId: string,
  connectionId: string,
): Promise<ModelResourceDependencyReport> {
  const profiles = await countOf(
    tx,
    profileVersionConnectionCount(connectionId),
  );
  const workflow = await countOf(tx, workflowConnectionCount(connectionId));
  const builder = await countOf(tx, builderConnectionCount(connectionId));
  const configuration = await countOf(
    tx,
    configurationConnectionCount(connectionId),
  );
  const batches = await countOf(tx, batchConnectionCount(connectionId));
  const history = await countOf(tx, historyConnectionCount(connectionId));
  const samples = [
    ...(await samplesOf(
      tx,
      "model_profile",
      "current",
      profileVersionConnectionSamples(workspaceId, connectionId),
    )),
    ...(await samplesOf(
      tx,
      "workflow",
      "current",
      workflowConnectionSamples(workspaceId, connectionId),
    )),
    ...(await samplesOf(
      tx,
      "builder_publication",
      "current",
      builderConnectionSamples(workspaceId, connectionId),
    )),
    ...(await samplesWithKind(
      tx,
      "current",
      configurationConnectionSamples(workspaceId, connectionId),
    )),
    ...(await samplesOf(
      tx,
      "batch_inference_job",
      "historical",
      batchConnectionSamples(workspaceId, connectionId),
    )),
    ...(await samplesWithKind(
      tx,
      "historical",
      historyConnectionSamples(workspaceId, connectionId),
    )),
  ];
  const currentCount = profiles + workflow + builder + configuration;
  const historicalCount = batches + history;
  return reportOf(
    currentCount,
    historicalCount,
    samples,
    await retainedCredentials(tx, connectionId),
  );
}

function reportOf(
  currentCount: number,
  historicalCount: number,
  samples: readonly ModelResourceDependencySample[],
  retainedCredentials: readonly ModelResourceRetainedCredential[],
): ModelResourceDependencyReport {
  return {
    complete: true,
    currentCount,
    historicalCount,
    deletable: currentCount === 0 && historicalCount === 0,
    samples,
    retainedCredentials,
  };
}

const modelsObject = (expression: SQL) => sql`
  case
    when jsonb_typeof(${expression}) = 'object' then ${expression}
    else '{}'::jsonb
  end
`;

function agentProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct av.id)::int as n
    from agent_versions av
    cross join lateral jsonb_each(${modelsObject(sql`av.manifest->'models'`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value->>'modelProfileVersionId'
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function agentProfileCount(profileId: string) {
  return sql`
    select count(distinct av.id)::int as n
    from agent_versions av
    cross join lateral jsonb_each(${modelsObject(sql`av.manifest->'models'`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value->>'modelProfileVersionId'
    where pv.model_profile_id = ${profileId}
  `;
}

function agentProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select distinct a.id as id, a.name as label
    from agent_versions av
    join agents a on a.id = av.agent_id
    cross join lateral jsonb_each(${modelsObject(sql`av.manifest->'models'`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value->>'modelProfileVersionId'
    where pv.model_profile_id = ${profileId}
      and a.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function configurationProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct docs.ref_id)::int as n
    from (
      select ec.id as ref_id, ec.evaluator::text as doc
      from evaluation_cases ec
      union all
      select v.id, v.definition_json::text
      from inference_routing_policy_versions v
    ) docs
    join model_profile_versions pv
      on strpos(docs.doc, '"' || pv.id || '"') > 0
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function configurationProfileCount(profileId: string) {
  return sql`
    select count(distinct docs.ref_id)::int as n
    from (
      select ec.id as ref_id, ec.evaluator::text as doc
      from evaluation_cases ec
      union all
      select v.id, v.definition_json::text
      from inference_routing_policy_versions v
    ) docs
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(docs.doc, '"' || pv.id || '"') > 0
  `;
}

function configurationProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select docs.kind as kind, docs.ref_id as id, docs.label as label
    from (
      select 'evaluation_case' as kind, ec.id as ref_id, ec.key as label,
        ec.evaluator::text as doc, sv.workspace_id as workspace_id
      from evaluation_cases ec
      join evaluation_suite_versions sv on sv.id = ec.evaluation_suite_version_id
      union all
      select 'inference_routing_policy', v.id, v.id, v.definition_json::text, v.workspace_id
      from inference_routing_policy_versions v
    ) docs
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(docs.doc, '"' || pv.id || '"') > 0
    where docs.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function historyProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct docs.ref_id)::int as n
    from (
      ${historyDocuments()}
    ) docs
    join model_profile_versions pv
      on strpos(docs.doc, '"' || pv.id || '"') > 0
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function historyProfileCount(profileId: string) {
  return sql`
    select count(distinct docs.ref_id)::int as n
    from (
      ${historyDocuments()}
    ) docs
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(docs.doc, '"' || pv.id || '"') > 0
  `;
}

function historyProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select docs.kind as kind, docs.ref_id as id, docs.label as label
    from (
      ${historyDocuments()}
    ) docs
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(docs.doc, '"' || pv.id || '"') > 0
    where docs.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function configurationConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(distinct docs.ref_id)::int as n
    from (
      select ec.id as ref_id, ec.evaluator::text as doc
      from evaluation_cases ec
      union all
      select v.id, v.definition_json::text
      from inference_routing_policy_versions v
    ) docs
    join model_provider_connection_versions cv
      on strpos(docs.doc, '"' || cv.id || '"') > 0
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function configurationConnectionCount(connectionId: string) {
  return sql`
    select count(distinct docs.ref_id)::int as n
    from (
      select ec.id as ref_id, ec.evaluator::text as doc
      from evaluation_cases ec
      union all
      select v.id, v.definition_json::text
      from inference_routing_policy_versions v
    ) docs
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(docs.doc, '"' || cv.id || '"') > 0
  `;
}

function configurationConnectionSamples(
  workspaceId: string,
  connectionId: string,
) {
  return sql`
    select docs.kind as kind, docs.ref_id as id, docs.label as label
    from (
      select 'evaluation_case' as kind, ec.id as ref_id, ec.key as label,
        ec.evaluator::text as doc, sv.workspace_id as workspace_id
      from evaluation_cases ec
      join evaluation_suite_versions sv on sv.id = ec.evaluation_suite_version_id
      union all
      select 'inference_routing_policy', v.id, v.id, v.definition_json::text, v.workspace_id
      from inference_routing_policy_versions v
    ) docs
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(docs.doc, '"' || cv.id || '"') > 0
    where docs.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function historyConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(distinct docs.ref_id)::int as n
    from (
      ${historyDocuments()}
    ) docs
    join model_provider_connection_versions cv
      on strpos(docs.doc, '"' || cv.id || '"') > 0
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function historyConnectionCount(connectionId: string) {
  return sql`
    select count(distinct docs.ref_id)::int as n
    from (
      ${historyDocuments()}
    ) docs
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(docs.doc, '"' || cv.id || '"') > 0
  `;
}

function historyConnectionSamples(workspaceId: string, connectionId: string) {
  return sql`
    select docs.kind as kind, docs.ref_id as id, docs.label as label
    from (
      ${historyDocuments()}
    ) docs
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(docs.doc, '"' || cv.id || '"') > 0
    where docs.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function historyDocuments() {
  return sql`
    select 'inference_routing_decision' as kind, d.id as ref_id, d.id as label,
      d.decision_json::text as doc, d.workspace_id as workspace_id
    from inference_routing_decisions d
    union all
    select 'evaluation_record', c.id, c.id,
      c.policy_snapshot::text, c.workspace_id
    from evaluation_comparisons c
    union all
    select 'evaluation_record', j.id, j.id, j.snapshot::text, j.workspace_id
    from evaluation_judge_tasks j
    union all
    select 'evaluation_record', g.evaluation_run_id, g.evaluation_run_id,
      g.policy_snapshot::text || g.assessment::text, g.workspace_id
    from evaluation_run_gate_assessments g
  `;
}

function workflowProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct wv.id)::int as n
    from workflow_versions wv
    join model_profile_versions pv
      on strpos(wv.definition::text, '"' || pv.id || '"') > 0
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function workflowProfileCount(profileId: string) {
  return sql`
    select count(distinct wv.id)::int as n
    from workflow_versions wv
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(wv.definition::text, '"' || pv.id || '"') > 0
  `;
}

function workflowProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select distinct w.id as id, w.name as label
    from workflow_versions wv
    join workflows w on w.id = wv.workflow_id
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(wv.definition::text, '"' || pv.id || '"') > 0
    where w.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function builderProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct bp.id)::int as n
    from builder_publications bp
    join model_profile_versions pv
      on strpos(bp.receipt::text, '"' || pv.id || '"') > 0
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function builderProfileCount(profileId: string) {
  return sql`
    select count(distinct bp.id)::int as n
    from builder_publications bp
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(bp.receipt::text, '"' || pv.id || '"') > 0
  `;
}

function builderProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select bp.id as id, bp.id as label
    from builder_publications bp
    join model_profile_versions pv
      on pv.model_profile_id = ${profileId}
     and strpos(bp.receipt::text, '"' || pv.id || '"') > 0
    where bp.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function runProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct r.id)::int as n
    from runs r
    cross join lateral jsonb_each_text(${modelsObject(sql`r.model_profile_version_bindings`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function runProfileCount(profileId: string) {
  return sql`
    select count(distinct r.id)::int as n
    from runs r
    cross join lateral jsonb_each_text(${modelsObject(sql`r.model_profile_version_bindings`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value
    where pv.model_profile_id = ${profileId}
  `;
}

function runProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select distinct r.id as id, r.id as label
    from runs r
    cross join lateral jsonb_each_text(${modelsObject(sql`r.model_profile_version_bindings`)}) as binding(key, value)
    join model_profile_versions pv on pv.id = binding.value
    where pv.model_profile_id = ${profileId}
      and r.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function runStepProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(distinct rs.id)::int as n
    from run_steps rs
    join model_profile_versions pv on pv.id = rs.model_profile_version_id
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
      and rs.model_profile_version_id is not null
    group by pv.model_profile_id
  `;
}

function runStepProfileCount(profileId: string) {
  return sql`
    select count(distinct rs.id)::int as n
    from run_steps rs
    join model_profile_versions pv on pv.id = rs.model_profile_version_id
    where pv.model_profile_id = ${profileId}
  `;
}

function runStepProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select rs.id as id, r.id as label
    from run_steps rs
    join runs r on r.id = rs.run_id
    join model_profile_versions pv on pv.id = rs.model_profile_version_id
    where pv.model_profile_id = ${profileId}
      and r.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function batchProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(*)::int as n
    from batch_inference_jobs b
    join model_profile_versions pv on pv.id = b.model_profile_version_id
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function batchProfileCount(profileId: string) {
  return sql`
    select count(*)::int as n
    from batch_inference_jobs b
    join model_profile_versions pv on pv.id = b.model_profile_version_id
    where pv.model_profile_id = ${profileId}
  `;
}

function batchProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select b.id as id, b.id as label
    from batch_inference_jobs b
    join model_profile_versions pv on pv.id = b.model_profile_version_id
    where pv.model_profile_id = ${profileId}
      and b.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function budgetProfileCounts(workspaceId: string) {
  return sql`
    select pv.model_profile_id as resource_id, count(*)::int as n
    from inference_budget_reservations b
    join model_profile_versions pv on pv.id = b.selected_model_profile_version_id
    join model_profiles p on p.id = pv.model_profile_id
    where p.workspace_id = ${workspaceId}
    group by pv.model_profile_id
  `;
}

function budgetProfileCount(profileId: string) {
  return sql`
    select count(*)::int as n
    from inference_budget_reservations b
    join model_profile_versions pv on pv.id = b.selected_model_profile_version_id
    where pv.model_profile_id = ${profileId}
  `;
}

function budgetProfileSamples(workspaceId: string, profileId: string) {
  return sql`
    select b.id as id, b.id as label
    from inference_budget_reservations b
    join model_profile_versions pv on pv.id = b.selected_model_profile_version_id
    where pv.model_profile_id = ${profileId}
      and b.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function profileVersionConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(distinct pv.model_profile_id)::int as n
    from model_profile_versions pv
    join model_provider_connection_versions cv
      on cv.id = pv.model_provider_connection_version_id
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function profileVersionConnectionCount(connectionId: string) {
  return sql`
    select count(distinct pv.model_profile_id)::int as n
    from model_profile_versions pv
    join model_provider_connection_versions cv
      on cv.id = pv.model_provider_connection_version_id
    where cv.connection_id = ${connectionId}
  `;
}

function profileVersionConnectionSamples(
  workspaceId: string,
  connectionId: string,
) {
  return sql`
    select distinct p.id as id, p.name as label
    from model_profile_versions pv
    join model_profiles p on p.id = pv.model_profile_id
    join model_provider_connection_versions cv
      on cv.id = pv.model_provider_connection_version_id
    where cv.connection_id = ${connectionId}
      and p.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function workflowConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(distinct wv.id)::int as n
    from workflow_versions wv
    join model_provider_connection_versions cv
      on strpos(wv.definition::text, '"' || cv.id || '"') > 0
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function workflowConnectionCount(connectionId: string) {
  return sql`
    select count(distinct wv.id)::int as n
    from workflow_versions wv
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(wv.definition::text, '"' || cv.id || '"') > 0
  `;
}

function workflowConnectionSamples(workspaceId: string, connectionId: string) {
  return sql`
    select distinct w.id as id, w.name as label
    from workflow_versions wv
    join workflows w on w.id = wv.workflow_id
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(wv.definition::text, '"' || cv.id || '"') > 0
    where w.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function builderConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(distinct bp.id)::int as n
    from builder_publications bp
    join model_provider_connection_versions cv
      on strpos(bp.receipt::text, '"' || cv.id || '"') > 0
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function builderConnectionCount(connectionId: string) {
  return sql`
    select count(distinct bp.id)::int as n
    from builder_publications bp
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(bp.receipt::text, '"' || cv.id || '"') > 0
  `;
}

function builderConnectionSamples(workspaceId: string, connectionId: string) {
  return sql`
    select bp.id as id, bp.id as label
    from builder_publications bp
    join model_provider_connection_versions cv
      on cv.connection_id = ${connectionId}
     and strpos(bp.receipt::text, '"' || cv.id || '"') > 0
    where bp.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

function batchConnectionCounts(workspaceId: string) {
  return sql`
    select cv.connection_id as resource_id, count(*)::int as n
    from batch_inference_jobs b
    join model_provider_connection_versions cv
      on cv.id = b.provider_connection_version_id
    join model_provider_connections c on c.id = cv.connection_id
    where c.workspace_id = ${workspaceId}
    group by cv.connection_id
  `;
}

function batchConnectionCount(connectionId: string) {
  return sql`
    select count(*)::int as n
    from batch_inference_jobs b
    join model_provider_connection_versions cv
      on cv.id = b.provider_connection_version_id
    where cv.connection_id = ${connectionId}
  `;
}

function batchConnectionSamples(workspaceId: string, connectionId: string) {
  return sql`
    select b.id as id, b.id as label
    from batch_inference_jobs b
    join model_provider_connection_versions cv
      on cv.id = b.provider_connection_version_id
    where cv.connection_id = ${connectionId}
      and b.workspace_id = ${workspaceId}
    limit ${SAMPLE_LIMIT}
  `;
}

async function retainedCredentials(
  tx: ModelResourceLockExecutor,
  connectionId: string,
): Promise<ModelResourceRetainedCredential[]> {
  const rows = await queryRows(
    tx,
    sql`
      select
        credential_ref->>'credentialId' as credential_id,
        credential_ref->>'credentialVersionId' as credential_version_id
      from model_provider_connection_versions
      where connection_id = ${connectionId}
        and credential_ref->>'source' = 'managed'
        and coalesce(credential_ref->>'credentialId', '') <> ''
    `,
  );
  const grouped = new Map<string, Set<string>>();
  for (const row of rows) {
    const credentialId = stringField(row, "credential_id");
    if (credentialId === undefined) {
      continue;
    }
    const versions = grouped.get(credentialId) ?? new Set<string>();
    const versionId = stringField(row, "credential_version_id");
    if (versionId !== undefined) {
      versions.add(versionId);
    }
    grouped.set(credentialId, versions);
  }
  const retained: ModelResourceRetainedCredential[] = [];
  for (const [credentialId, versions] of grouped) {
    const shared = await countOf(
      tx,
      sql`
        select count(*)::int as n
        from model_provider_connection_versions
        where connection_id <> ${connectionId}
          and credential_ref->>'credentialId' = ${credentialId}
      `,
    );
    retained.push({
      credentialId,
      credentialVersionIds: [...versions],
      unusedAfterDeletion: shared === 0,
    });
  }
  return retained;
}

async function addGrouped(
  tx: ModelResourceLockExecutor,
  target: Map<string, ModelResourceUsageCount>,
  bucket: UsageBucket,
  query: SQL,
): Promise<void> {
  for (const row of await queryRows(tx, query)) {
    const id = stringField(row, "resource_id");
    if (id === undefined) {
      continue;
    }
    const current = target.get(id) ?? {
      id,
      currentCount: 0,
      historicalCount: 0,
    };
    const amount = numberField(row, "n");
    target.set(id, {
      ...current,
      currentCount: current.currentCount + (bucket === "current" ? amount : 0),
      historicalCount:
        current.historicalCount + (bucket === "historical" ? amount : 0),
    });
  }
}

async function countOf(
  tx: ModelResourceLockExecutor,
  query: SQL,
): Promise<number> {
  const [row] = await queryRows(tx, query);
  return row === undefined ? 0 : numberField(row, "n");
}

const DEPENDENCY_KINDS = new Set<string>([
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
]);

async function samplesWithKind(
  tx: ModelResourceLockExecutor,
  usage: ModelResourceDependencySample["usage"],
  query: SQL,
): Promise<ModelResourceDependencySample[]> {
  return (await queryRows(tx, query)).flatMap((row) => {
    const id = stringField(row, "id");
    const kind = stringField(row, "kind");
    if (id === undefined || kind === undefined || !DEPENDENCY_KINDS.has(kind)) {
      return [];
    }
    const label = stringField(row, "label");
    return [
      {
        kind: kind as ModelResourceDependencySample["kind"],
        usage,
        id,
        ...(label === undefined || label === id ? {} : { label }),
      },
    ];
  });
}

async function samplesOf(
  tx: ModelResourceLockExecutor,
  kind: ModelResourceDependencySample["kind"],
  usage: ModelResourceDependencySample["usage"],
  query: SQL,
): Promise<ModelResourceDependencySample[]> {
  return (await queryRows(tx, query)).flatMap((row) => {
    const id = stringField(row, "id");
    if (id === undefined) {
      return [];
    }
    const label = stringField(row, "label");
    return [
      {
        kind,
        usage,
        id,
        ...(label === undefined || label === id ? {} : { label }),
      },
    ];
  });
}

async function idList(
  tx: ModelResourceLockExecutor,
  query: SQL,
): Promise<string[]> {
  return (await queryRows(tx, query)).flatMap((row) => {
    const id = stringField(row, "id");
    return id === undefined ? [] : [id];
  });
}

async function queryRows(
  tx: ModelResourceLockExecutor,
  query: SQL,
): Promise<Record<string, unknown>[]> {
  const result = await tx.execute(query);
  if (!Array.isArray(result)) {
    return [];
  }
  return result.filter(
    (row): row is Record<string, unknown> =>
      typeof row === "object" && row !== null,
  );
}

function stringField(
  row: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function numberField(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
