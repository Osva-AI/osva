import {
  Archive,
  ArchiveRestore,
  Box,
  Ellipsis,
  KeyRound,
  Network,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";

import { ConsoleApiError } from "../../lib/console-api";
import type {
  ModelResourceDependencyReport,
  ModelResourceDependencySample,
  ModelResourceUsageCount,
} from "../../hooks/use-models";
import {
  useArchiveModelConnectionMutation,
  useArchiveModelProfileMutation,
  useDeleteModelConnectionMutation,
  useDeleteModelProfileMutation,
  useModelConnectionDependenciesQuery,
  useModelProfileDependenciesQuery,
  useRenameModelConnectionMutation,
  useRenameModelProfileMutation,
  useRestoreModelConnectionMutation,
  useRestoreModelProfileMutation,
} from "../../hooks/use-models";
import { ShellPopover } from "../app-shell/shell-popover";
import { Button } from "../ui/button";
import { ModalDialog } from "../ui/modal-dialog";
import {
  LifecycleBlockedDeletionDialog,
  LifecycleDeleteConfirmation,
} from "./lifecycle-confirmation-dialog";

export function describeModelUsage(
  usage: ModelResourceUsageCount | undefined,
  complete: boolean,
  subject: "agents" | "models",
): string | undefined {
  if (!complete || usage === undefined) {
    return undefined;
  }
  const total = usage.currentCount + usage.historicalCount;
  if (total === 0) {
    return "Unused";
  }
  if (usage.currentCount > 0 && usage.historicalCount === 0) {
    return usage.currentCount === 1
      ? `1 ${subject === "agents" ? "agent" : "model"}`
      : `${String(usage.currentCount)} ${subject}`;
  }
  if (usage.currentCount === 0) {
    return `${String(usage.historicalCount)} past ${usage.historicalCount === 1 ? "record" : "records"}`;
  }
  return `${String(usage.currentCount)} current, ${String(usage.historicalCount)} past`;
}

export function ModelLifecycleMenu(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly name: string;
  readonly lifecycleStatus?: "ACTIVE" | "ARCHIVED";
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
  readonly deletable: boolean;
  readonly providerId?: string;
  readonly resourceDetail?: string;
  readonly manageTo: string;
  readonly includeManageLink?: boolean;
  readonly onManageConnection?: () => void;
  readonly onUpdateApiKey?: () => void;
  readonly onViewDependencies?: () => void;
  readonly onAddModel?: () => void;
  readonly detailMenu?: boolean;
  readonly extraLinks?: readonly {
    readonly label: string;
    readonly to: string;
  }[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const archived = props.lifecycleStatus === "ARCHIVED";
  const showManageLink = props.includeManageLink !== false;
  const detailMenu = props.detailMenu === true;
  if (!props.canWrite && !detailMenu) {
    return null;
  }

  function closeMenu(): void {
    setMenuOpen(false);
  }

  function openRename(): void {
    closeMenu();
    setRenameOpen(true);
  }

  function openDelete(): void {
    closeMenu();
    setDeleteOpen(true);
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="models-row-menu-trigger"
        aria-haspopup="menu"
        aria-label="More actions"
        title="More actions"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <Ellipsis size={16} strokeWidth={2} aria-hidden="true" />
        <span className="sr-only">More</span>
      </button>
      <ShellPopover
        open={menuOpen}
        label="Row actions"
        anchorRef={anchorRef}
        onClose={closeMenu}
        align="end"
      >
        <div className="shell-popover-menu models-row-menu-panel" role="menu">
          {props.kind === "connection" && props.onAddModel !== undefined ? (
            <button
              type="button"
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              onClick={() => {
                closeMenu();
                props.onAddModel?.();
              }}
            >
              <Plus size={16} strokeWidth={1.85} aria-hidden="true" />
              Add model
            </button>
          ) : null}
          {showManageLink ? (
            props.onManageConnection !== undefined ? (
              <button
                type="button"
                className="shell-popover-item models-row-menu-item"
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  props.onManageConnection?.();
                }}
              >
                <Settings2 size={16} strokeWidth={1.85} aria-hidden="true" />
                {props.kind === "model" ? "Manage model" : "Manage connection"}
              </button>
            ) : (
              <Link
                className="shell-popover-item models-row-menu-item"
                role="menuitem"
                to={props.manageTo}
                onClick={closeMenu}
              >
                <Settings2 size={16} strokeWidth={1.85} aria-hidden="true" />
                {props.kind === "model" ? "Manage model" : "Manage connection"}
              </Link>
            )
          ) : null}
          {props.onUpdateApiKey !== undefined ? (
            <button
              type="button"
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              onClick={() => {
                closeMenu();
                props.onUpdateApiKey?.();
              }}
            >
              <KeyRound size={16} strokeWidth={1.85} aria-hidden="true" />
              Update API key
            </button>
          ) : null}
          {props.extraLinks?.map((link) => (
            <Link
              key={link.to}
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              to={link.to}
              onClick={closeMenu}
            >
              {link.label}
            </Link>
          ))}
          {props.onViewDependencies !== undefined ? (
            <button
              type="button"
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              onClick={() => {
                closeMenu();
                props.onViewDependencies?.();
              }}
            >
              <Network size={16} strokeWidth={1.85} aria-hidden="true" />
              View dependencies
            </button>
          ) : (
            <Link
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              to={`${props.manageTo}#usage`}
              onClick={closeMenu}
            >
              <Network size={16} strokeWidth={1.85} aria-hidden="true" />
              View dependencies
            </Link>
          )}
          {props.canWrite ? (
            <button
              type="button"
              className="shell-popover-item models-row-menu-item"
              role="menuitem"
              onClick={openRename}
            >
              <Pencil size={16} strokeWidth={1.85} aria-hidden="true" />
              Rename
            </button>
          ) : null}
          {props.canWrite && !archived ? (
            <ArchiveMenuItem
              kind={props.kind}
              id={props.id}
              onDone={closeMenu}
            />
          ) : null}
          {props.canWrite && archived ? (
            <RestoreMenuItem
              kind={props.kind}
              id={props.id}
              onDone={closeMenu}
            />
          ) : null}
          {props.canAdmin ? (
            <button
              type="button"
              className="shell-popover-item shell-popover-item--danger models-row-menu-item"
              role="menuitem"
              onClick={openDelete}
            >
              <Trash2 size={16} strokeWidth={1.85} aria-hidden="true" />
              Delete
            </button>
          ) : null}
        </div>
      </ShellPopover>
      {renameOpen ? (
        <RenameDialog
          kind={props.kind}
          id={props.id}
          name={props.name}
          onClose={() => setRenameOpen(false)}
        />
      ) : null}
      {deleteOpen ? (
        <DeleteDialog
          kind={props.kind}
          id={props.id}
          name={props.name}
          providerId={props.providerId}
          resourceDetail={props.resourceDetail}
          canWrite={props.canWrite}
          archived={archived}
          onClose={() => setDeleteOpen(false)}
        />
      ) : null}
    </>
  );
}

function ArchiveMenuItem(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly onDone: () => void;
}) {
  const archiveProfile = useArchiveModelProfileMutation();
  const archiveConnection = useArchiveModelConnectionMutation();
  const pending =
    props.kind === "model"
      ? archiveProfile.isPending
      : archiveConnection.isPending;
  return (
    <button
      type="button"
      className="shell-popover-item models-row-menu-item"
      role="menuitem"
      disabled={pending}
      onClick={() => {
        if (props.kind === "model") {
          archiveProfile.mutate(props.id, { onSuccess: props.onDone });
          return;
        }
        archiveConnection.mutate(props.id, { onSuccess: props.onDone });
      }}
    >
      <Archive size={16} strokeWidth={1.85} aria-hidden="true" />
      Archive
    </button>
  );
}

function RestoreMenuItem(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly onDone: () => void;
}) {
  const restoreProfile = useRestoreModelProfileMutation();
  const restoreConnection = useRestoreModelConnectionMutation();
  const pending =
    props.kind === "model"
      ? restoreProfile.isPending
      : restoreConnection.isPending;
  return (
    <button
      type="button"
      className="shell-popover-item models-row-menu-item"
      role="menuitem"
      disabled={pending}
      onClick={() => {
        if (props.kind === "model") {
          restoreProfile.mutate(props.id, { onSuccess: props.onDone });
          return;
        }
        restoreConnection.mutate(props.id, { onSuccess: props.onDone });
      }}
    >
      <ArchiveRestore size={16} strokeWidth={1.85} aria-hidden="true" />
      Restore
    </button>
  );
}

export function ModelDependencySection(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly sectionRef?: RefObject<HTMLElement | null>;
}) {
  const profileQuery = useModelProfileDependenciesQuery(
    props.kind === "model" ? props.id : undefined,
  );
  const connectionQuery = useModelConnectionDependenciesQuery(
    props.kind === "connection" ? props.id : undefined,
  );
  const query = props.kind === "model" ? profileQuery : connectionQuery;
  const report = query.data;
  return (
    <section
      className="models-resource-detail-card panel models-usage-section"
      id="usage"
      ref={props.sectionRef as RefObject<HTMLElement> | undefined}
      tabIndex={-1}
      aria-labelledby="models-usage-heading"
    >
      <div className="models-resource-detail-card-head">
        <span className="models-resource-detail-card-icon" aria-hidden="true">
          <Network size={20} strokeWidth={1.85} />
        </span>
        <h2
          id="models-usage-heading"
          className="models-resource-detail-card-title"
        >
          Usage
        </h2>
      </div>
      <div className="models-resource-detail-card-body">
        {query.isPending ? <p className="muted">Checking usage…</p> : null}
        {query.isError ? (
          <p className="muted">Usage could not be loaded.</p>
        ) : null}
        {report?.complete === true ? (
          <>
            <div className="models-usage-tiles">
              <div className="models-usage-tile">
                <strong>{String(report.currentCount)}</strong>
                <span className="muted">Current references</span>
              </div>
              <div className="models-usage-tile">
                <strong>{String(report.historicalCount)}</strong>
                <span className="muted">Historical references</span>
              </div>
            </div>
            {report.samples.length === 0 ? (
              <div className="models-usage-empty" role="status">
                <Box size={20} strokeWidth={1.85} aria-hidden="true" />
                <p>Nothing references this yet.</p>
              </div>
            ) : (
              <ul className="models-dependency-rows">
                {report.samples.map((sample) => (
                  <li key={`${sample.kind}-${sample.id}`}>
                    <DependencyRow sample={sample} />
                  </li>
                ))}
              </ul>
            )}
            {props.kind === "connection" &&
            report.retainedCredentials.some(
              (credential) => credential.unusedAfterDeletion,
            ) ? (
              <p className="muted models-usage-footnote">
                The saved API key is only used by this connection. Deleting the
                connection keeps the key stored until an administrator revokes
                it.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

function DependencyRow(props: {
  readonly sample: ModelResourceDependencySample;
}) {
  const label = props.sample.label ?? props.sample.id;
  const to = dependencyHref(props.sample);
  const usageLabel =
    props.sample.usage === "current" ? "Current" : "Historical";
  return (
    <div className="models-dependency-row">
      <Box size={18} strokeWidth={1.85} aria-hidden="true" />
      <span className="models-dependency-row-label grow">
        {to === undefined ? (
          label
        ) : (
          <Link to={to} className="models-dependency-row-link">
            {label}
          </Link>
        )}
      </span>
      <span className="models-dependency-row-meta muted">{usageLabel}</span>
    </div>
  );
}

function dependencyHref(
  sample: ModelResourceDependencySample,
): string | undefined {
  if (sample.kind === "agent") {
    return `/agents/${sample.id}`;
  }
  if (sample.kind === "workflow") {
    return `/workflows/${sample.id}`;
  }
  if (sample.kind === "run") {
    return `/runs/${sample.id}`;
  }
  if (sample.kind === "model_profile") {
    return `/models/${sample.id}`;
  }
  if (sample.kind === "run_step" && sample.label !== undefined) {
    return `/runs/${sample.label}`;
  }
  return undefined;
}

function RenameDialog(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly name: string;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState(props.name);
  const renameProfile = useRenameModelProfileMutation();
  const renameConnection = useRenameModelConnectionMutation();
  const pending =
    props.kind === "model"
      ? renameProfile.isPending
      : renameConnection.isPending;
  return (
    <ModalDialog
      open
      title="Rename"
      description="This changes the display name. Saved configuration versions stay the same."
      onClose={props.onClose}
      className="dialog-panel models-setup-dialog-panel models-lifecycle-dialog-panel"
      testId="models-rename-dialog"
    >
      <label>
        Name
        <input
          className="ui-control"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div className="models-lifecycle-dialog-actions">
        <Button type="button" variant="secondary" onClick={props.onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={pending || name.trim().length === 0}
          onClick={() => {
            const next = name.trim();
            const done = () => props.onClose();
            if (props.kind === "model") {
              renameProfile.mutate(
                { id: props.id, name: next },
                { onSuccess: done },
              );
              return;
            }
            renameConnection.mutate(
              { id: props.id, name: next },
              { onSuccess: done },
            );
          }}
        >
          Save name
        </Button>
      </div>
    </ModalDialog>
  );
}

function DeleteDialog(props: {
  readonly kind: "model" | "connection";
  readonly id: string;
  readonly name: string;
  readonly providerId?: string;
  readonly resourceDetail?: string;
  readonly canWrite: boolean;
  readonly archived: boolean;
  readonly onClose: () => void;
}) {
  const profileQuery = useModelProfileDependenciesQuery(
    props.kind === "model" ? props.id : undefined,
  );
  const connectionQuery = useModelConnectionDependenciesQuery(
    props.kind === "connection" ? props.id : undefined,
  );
  const deleteProfile = useDeleteModelProfileMutation();
  const deleteConnection = useDeleteModelConnectionMutation();
  const archiveProfile = useArchiveModelProfileMutation();
  const archiveConnection = useArchiveModelConnectionMutation();
  const [blocked, setBlocked] = useState<
    ModelResourceDependencyReport | undefined
  >();
  const report =
    blocked ??
    (props.kind === "model" ? profileQuery.data : connectionQuery.data);
  const error =
    props.kind === "model" ? deleteProfile.error : deleteConnection.error;
  const pending =
    props.kind === "model"
      ? deleteProfile.isPending
      : deleteConnection.isPending;
  const blockedReport = blocked ?? readBlockedReport(error);
  const shown = blockedReport ?? report;
  const cannotDelete = shown !== undefined && shown.deletable === false;
  const archivePending =
    archiveProfile.isPending || archiveConnection.isPending;

  function archiveResource(): void {
    const done = () => props.onClose();
    if (props.kind === "model") {
      archiveProfile.mutate(props.id, { onSuccess: done });
      return;
    }
    archiveConnection.mutate(props.id, { onSuccess: done });
  }

  function deleteResource(): void {
    const onError = (failure: unknown) => {
      const next = readBlockedReport(failure);
      if (next !== undefined) {
        setBlocked(next);
      }
    };
    if (props.kind === "model") {
      deleteProfile.mutate(props.id, {
        onSuccess: () => props.onClose(),
        onError,
      });
      return;
    }
    deleteConnection.mutate(props.id, {
      onSuccess: () => props.onClose(),
      onError,
    });
  }

  const blockedExplanation = `${props.name} cannot be deleted because other resources depend on it.`;
  let deleteExplanation =
    props.kind === "model"
      ? "This will permanently remove the selected model configuration and its saved versions."
      : "This will permanently remove the selected provider connection and its saved configuration versions.";
  if (
    props.kind === "connection" &&
    shown?.retainedCredentials.some(
      (credential) => credential.unusedAfterDeletion,
    )
  ) {
    deleteExplanation = `${deleteExplanation} The saved API key remains stored until an administrator revokes it.`;
  }

  if (cannotDelete && shown !== undefined) {
    return (
      <LifecycleBlockedDeletionDialog
        open
        kind={props.kind}
        resourceName={props.name}
        explanation={blockedExplanation}
        report={shown}
        showArchive={props.canWrite && !props.archived}
        pending={archivePending}
        onClose={props.onClose}
        onArchive={archiveResource}
      />
    );
  }

  return (
    <LifecycleDeleteConfirmation
      open
      kind={props.kind}
      resourceName={props.name}
      resourceDetail={props.resourceDetail}
      providerId={props.providerId}
      explanation={deleteExplanation}
      showArchiveInstead={props.canWrite && !props.archived}
      pending={pending}
      onClose={props.onClose}
      onArchive={archiveResource}
      onDelete={deleteResource}
    />
  );
}

function readBlockedReport(
  error: unknown,
): ModelResourceDependencyReport | undefined {
  if (!(error instanceof ConsoleApiError) || error.status !== 409) {
    return undefined;
  }
  const dependencies = error.body.dependencies;
  if (typeof dependencies !== "object" || dependencies === null) {
    return undefined;
  }
  const report = dependencies as Partial<ModelResourceDependencyReport>;
  if (report.complete !== true || !Array.isArray(report.samples)) {
    return undefined;
  }
  return report as ModelResourceDependencyReport;
}
