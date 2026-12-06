import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Box,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";

import type {
  ModelResourceDependencyReport,
  ModelResourceDependencySample,
} from "../../hooks/use-models";
import { Button } from "../ui/button";
import {
  AnimatedDialogPanel,
  AnimatedDialogRoot,
} from "../ui/animated-dialog-shell";
import { ProviderLogo } from "./provider-logo";

export function LifecycleDeleteConfirmation(props: {
  readonly open: boolean;
  readonly kind: "model" | "connection";
  readonly resourceName: string;
  readonly resourceDetail?: string;
  readonly providerId?: string;
  readonly explanation: string;
  readonly showArchiveInstead: boolean;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onArchive: () => void;
  readonly onDelete: () => void;
}) {
  const title = props.kind === "model" ? "Delete model?" : "Delete connection?";
  const deleteLabel =
    props.kind === "model" ? "Delete model" : "Delete connection";

  return (
    <AnimatedDialogRoot
      open={props.open}
      onOverlayClose={props.pending ? undefined : props.onClose}
    >
      <AnimatedDialogPanel
        className="dialog-panel models-confirmation-dialog"
        role="dialog"
        ariaModal
        testId="models-delete-dialog"
      >
        <header className="models-confirmation-dialog-header">
          <span
            className="models-confirmation-icon-tile models-confirmation-icon-tile--danger"
            aria-hidden="true"
          >
            <Trash2 size={24} strokeWidth={1.85} />
          </span>
          <button
            type="button"
            className="models-confirmation-close"
            aria-label="Close"
            disabled={props.pending}
            onClick={props.onClose}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </header>
        <div className="models-confirmation-dialog-body">
          <h2 className="models-confirmation-title">{title}</h2>
          <p className="models-confirmation-lead muted">{props.explanation}</p>
          <ResourcePreviewCard
            name={props.resourceName}
            detail={props.resourceDetail}
            providerId={props.providerId}
          />
          <div className="models-confirmation-warning" role="note">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <div>
              <strong>This action cannot be undone.</strong>
              <p className="muted">
                Archive the {props.kind === "model" ? "model" : "connection"}{" "}
                instead if you may need it later.
              </p>
            </div>
          </div>
        </div>
        <footer className="models-confirmation-dialog-footer">
          {props.showArchiveInstead ? (
            <Button
              type="button"
              variant="ghost"
              className="models-confirmation-archive-quiet"
              disabled={props.pending}
              onClick={props.onArchive}
            >
              Archive instead
            </Button>
          ) : (
            <span className="models-confirmation-footer-spacer" />
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={props.pending}
            onClick={props.onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={props.pending}
            onClick={props.onDelete}
          >
            <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
            {deleteLabel}
          </Button>
        </footer>
      </AnimatedDialogPanel>
    </AnimatedDialogRoot>
  );
}

export function LifecycleBlockedDeletionDialog(props: {
  readonly open: boolean;
  readonly kind: "model" | "connection";
  readonly resourceName: string;
  readonly explanation: string;
  readonly report: ModelResourceDependencyReport;
  readonly showArchive: boolean;
  readonly pending: boolean;
  readonly onClose: () => void;
  readonly onArchive: () => void;
}) {
  const title =
    props.kind === "model" ? "Model is in use" : "Connection is in use";

  return (
    <AnimatedDialogRoot open={props.open} onOverlayClose={props.onClose}>
      <AnimatedDialogPanel
        className="dialog-panel models-confirmation-dialog"
        role="dialog"
        ariaModal
        testId="models-delete-dialog"
      >
        <div className="models-confirmation-dialog-body">
          <span
            className="models-confirmation-icon-tile models-confirmation-icon-tile--warn"
            aria-hidden="true"
          >
            <ShieldAlert size={24} strokeWidth={1.85} />
          </span>
          <h2 className="models-confirmation-title">{title}</h2>
          <p className="models-confirmation-lead muted">{props.explanation}</p>
          <div className="models-confirmation-counts">
            <CountTile
              value={props.report.currentCount}
              label="Current references"
            />
            <CountTile
              value={props.report.historicalCount}
              label="Historical references"
            />
          </div>
          {props.report.samples.length > 0 ? (
            <>
              <p className="models-confirmation-section-label">
                Dependent resources
              </p>
              <ul className="models-confirmation-deps" role="list">
                {props.report.samples.map((sample) => (
                  <li key={`${sample.kind}-${sample.id}`}>
                    <DependencyRow sample={sample} onNavigate={props.onClose} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="models-confirmation-archive-hint muted">
            Archiving prevents new configurations from using this resource while
            preserving existing references.
          </p>
        </div>
        <footer className="models-confirmation-dialog-footer">
          <span className="models-confirmation-footer-spacer" />
          <Button type="button" variant="secondary" onClick={props.onClose}>
            Close
          </Button>
          {props.showArchive ? (
            <Button
              type="button"
              variant="primary"
              loading={props.pending}
              onClick={props.onArchive}
            >
              <Archive size={16} strokeWidth={2} aria-hidden="true" />
              Archive {props.kind === "model" ? "model" : "connection"}
            </Button>
          ) : null}
        </footer>
      </AnimatedDialogPanel>
    </AnimatedDialogRoot>
  );
}

function ResourcePreviewCard(props: {
  readonly name: string;
  readonly detail?: string;
  readonly providerId?: string;
}) {
  return (
    <div className="models-confirmation-resource">
      {props.providerId !== undefined ? (
        <ProviderLogo provider={props.providerId} size="lg" />
      ) : (
        <span
          className="models-confirmation-resource-fallback"
          aria-hidden="true"
        >
          <Box size={22} strokeWidth={1.85} />
        </span>
      )}
      <div className="models-confirmation-resource-copy">
        <p className="models-confirmation-resource-name">{props.name}</p>
        {props.detail !== undefined && props.detail.length > 0 ? (
          <p className="models-confirmation-resource-detail muted">
            {props.detail}
          </p>
        ) : null}
      </div>
      <Box
        size={18}
        strokeWidth={1.85}
        className="models-confirmation-resource-type muted"
        aria-hidden="true"
      />
    </div>
  );
}

function CountTile(props: { readonly value: number; readonly label: string }) {
  return (
    <div className="models-confirmation-count">
      <strong>{String(props.value)}</strong>
      <span className="muted">{props.label}</span>
    </div>
  );
}

function DependencyRow(props: {
  readonly sample: ModelResourceDependencySample;
  readonly onNavigate: () => void;
}) {
  const label = props.sample.label ?? props.sample.id;
  const to = dependencyHref(props.sample);
  const content = (
    <>
      <Box
        size={16}
        strokeWidth={1.85}
        className="models-confirmation-dep-icon"
        aria-hidden="true"
      />
      <span className="models-confirmation-dep-label">{label}</span>
      <ArrowUpRight
        size={16}
        strokeWidth={1.85}
        className="models-confirmation-dep-arrow"
        aria-hidden="true"
      />
    </>
  );
  if (to === undefined) {
    return (
      <div className="models-confirmation-dep-row is-static">{content}</div>
    );
  }
  return (
    <Link
      className="models-confirmation-dep-row"
      to={to}
      onClick={props.onNavigate}
    >
      {content}
    </Link>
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
