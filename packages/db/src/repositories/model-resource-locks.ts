import {
  InvalidModelBindingError,
  ModelResourceArchivedError,
} from "@osva/domain";
import { sql, type SQL } from "drizzle-orm";

export interface ModelResourceLockExecutor {
  execute(query: SQL): Promise<unknown>;
}

export interface LockModelResourceReferencesInput {
  readonly workspaceId: string;
  readonly modelProfileIds?: readonly string[];
  readonly connectionIds?: readonly string[];
  readonly modelProfileVersionIds?: readonly string[];
  readonly connectionVersionIds?: readonly string[];
  readonly documents?: readonly string[];
  readonly rejectMissingModelProfileVersions?: boolean;
  readonly rejectMissingConnectionVersions?: boolean;
  readonly rejectArchivedProfiles?: boolean;
  readonly rejectArchivedConnections?: boolean;
}

interface ResolvedVersion {
  readonly id: string;
  readonly parentId: string;
}

export function modelProfileVersionIdsFromManifest(manifest: {
  readonly models?: Readonly<
    Record<string, { readonly modelProfileVersionId?: string }>
  >;
}): string[] {
  const models = manifest.models;
  if (models === undefined) {
    return [];
  }
  const ids: string[] = [];
  for (const binding of Object.values(models)) {
    const id = binding?.modelProfileVersionId;
    if (typeof id === "string" && id.length > 0) {
      ids.push(id);
    }
  }
  return ids;
}

export async function lockModelResourceReferences(
  tx: ModelResourceLockExecutor,
  input: LockModelResourceReferencesInput,
): Promise<void> {
  const explicitProfileVersions = unique(input.modelProfileVersionIds ?? []);
  const explicitConnectionVersions = unique(input.connectionVersionIds ?? []);
  const quoted = quotedIdentifiers(input.documents ?? []);
  const profileCandidates = unique([...explicitProfileVersions, ...quoted]);
  const connectionCandidates = unique([
    ...explicitConnectionVersions,
    ...quoted,
  ]);

  const profileVersions = await resolveProfileVersions(
    tx,
    input.workspaceId,
    profileCandidates,
  );
  const connectionVersions = await resolveConnectionVersions(
    tx,
    input.workspaceId,
    connectionCandidates,
  );

  if (input.rejectMissingModelProfileVersions === true) {
    const found = new Set(profileVersions.map((version) => version.id));
    for (const id of explicitProfileVersions) {
      if (!found.has(id)) {
        throw new InvalidModelBindingError(
          `Model binding references unknown ModelProfileVersion '${id}'.`,
        );
      }
    }
  }

  if (input.rejectMissingConnectionVersions === true) {
    const found = new Set(connectionVersions.map((version) => version.id));
    for (const id of explicitConnectionVersions) {
      if (!found.has(id)) {
        throw new InvalidModelBindingError(
          `Model binding references unknown provider connection version '${id}'.`,
        );
      }
    }
  }

  const lockIds = unique([
    ...(input.modelProfileIds ?? []),
    ...(input.connectionIds ?? []),
    ...profileVersions.flatMap((version) => [version.id, version.parentId]),
    ...connectionVersions.flatMap((version) => [version.id, version.parentId]),
  ]).sort();

  for (const id of lockIds) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`,
    );
  }

  const watched = unique([
    ...profileVersions.map((version) => version.id),
    ...connectionVersions.map((version) => version.id),
  ]);
  if (watched.length > 0) {
    const still = await existingVersionIds(tx, watched);
    if (still.size !== watched.length) {
      throw new InvalidModelBindingError(
        "This model configuration is no longer available.",
      );
    }
  }

  if (input.rejectArchivedProfiles === true) {
    const profileIds = unique([
      ...(input.modelProfileIds ?? []),
      ...profileVersions.map((version) => version.parentId),
    ]);
    if (
      await anyArchived(tx, "model_profiles", input.workspaceId, profileIds)
    ) {
      throw new ModelResourceArchivedError(
        "Archived models cannot be selected for a new configuration.",
      );
    }
  }

  if (input.rejectArchivedConnections === true) {
    const connectionIds = unique([
      ...(input.connectionIds ?? []),
      ...connectionVersions.map((version) => version.parentId),
    ]);
    if (
      await anyArchived(
        tx,
        "model_provider_connections",
        input.workspaceId,
        connectionIds,
      )
    ) {
      throw new ModelResourceArchivedError(
        "Archived provider connections cannot be selected for a new configuration.",
      );
    }
  }
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => id.length > 0))];
}

function quotedIdentifiers(documents: readonly string[]): string[] {
  const ids: string[] = [];
  for (const document of documents) {
    for (const match of document.matchAll(/"([^"]{1,200})"/g)) {
      const value = match[1];
      if (value !== undefined && value.length > 0) {
        ids.push(value);
      }
    }
  }
  return ids;
}

function sqlTextList(ids: readonly string[]) {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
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

async function resolveProfileVersions(
  tx: ModelResourceLockExecutor,
  workspaceId: string,
  ids: readonly string[],
): Promise<ResolvedVersion[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await queryRows(
    tx,
    sql`
      select v.id as id, v.model_profile_id as parent_id
      from model_profile_versions v
      join model_profiles p on p.id = v.model_profile_id
      where p.workspace_id = ${workspaceId}
        and v.id in (${sqlTextList(ids)})
    `,
  );
  return rows.flatMap((row) => {
    const id = stringField(row, "id");
    const parentId = stringField(row, "parent_id");
    return id === undefined || parentId === undefined ? [] : [{ id, parentId }];
  });
}

async function resolveConnectionVersions(
  tx: ModelResourceLockExecutor,
  workspaceId: string,
  ids: readonly string[],
): Promise<ResolvedVersion[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await queryRows(
    tx,
    sql`
      select v.id as id, v.connection_id as parent_id
      from model_provider_connection_versions v
      join model_provider_connections c on c.id = v.connection_id
      where c.workspace_id = ${workspaceId}
        and v.id in (${sqlTextList(ids)})
    `,
  );
  return rows.flatMap((row) => {
    const id = stringField(row, "id");
    const parentId = stringField(row, "parent_id");
    return id === undefined || parentId === undefined ? [] : [{ id, parentId }];
  });
}

async function existingVersionIds(
  tx: ModelResourceLockExecutor,
  ids: readonly string[],
): Promise<Set<string>> {
  const rows = await queryRows(
    tx,
    sql`
      select id from model_profile_versions where id in (${sqlTextList(ids)})
      union
      select id from model_provider_connection_versions where id in (${sqlTextList(ids)})
    `,
  );
  return new Set(
    rows.flatMap((row) => {
      const id = stringField(row, "id");
      return id === undefined ? [] : [id];
    }),
  );
}

async function anyArchived(
  tx: ModelResourceLockExecutor,
  table: "model_profiles" | "model_provider_connections",
  workspaceId: string,
  ids: readonly string[],
): Promise<boolean> {
  if (ids.length === 0) {
    return false;
  }
  const rows = await queryRows(
    tx,
    table === "model_profiles"
      ? sql`
          select id
          from model_profiles
          where workspace_id = ${workspaceId}
            and status = 'ARCHIVED'
            and id in (${sqlTextList(ids)})
          limit 1
        `
      : sql`
          select id
          from model_provider_connections
          where workspace_id = ${workspaceId}
            and status = 'ARCHIVED'
            and id in (${sqlTextList(ids)})
          limit 1
        `,
  );
  return rows.length > 0;
}

function stringField(
  row: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
