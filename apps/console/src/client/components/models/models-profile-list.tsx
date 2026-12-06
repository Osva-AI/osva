import { Activity, RotateCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Link } from "react-router-dom";

import { ModelLifecycleMenu } from "./model-lifecycle-controls";
import { Button, LinkButton } from "../ui/button";
import { DataTableRegion } from "../ui/data-table-region";
import { ProviderLogo } from "./provider-logo";
import {
  describeModelOperationalListAction,
  describeModelOperationalStatus,
  type ModelOperationalStatus,
} from "../../lib/model-operational-status";
import { formatModelListVersionLabel } from "../../lib/model-guided-setup";
import { formatModelProviderLabel } from "../../lib/model-resource-presentation";

export interface ModelsProfileListItem {
  readonly profileId: string;
  readonly name: string;
  readonly provider?: string;
  readonly model?: string;
  readonly status: ModelOperationalStatus;
  readonly lastVerifiedLabel?: string;
  readonly versionNumber?: number;
  readonly versionCount: number;
  readonly lifecycleStatus?: "ACTIVE" | "ARCHIVED";
  readonly usageLabel?: string;
  readonly deletable?: boolean;
}

export function ModelsProfileList(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
  readonly onTestModel?: (profileId: string) => void;
  readonly canWrite?: boolean;
  readonly canAdmin?: boolean;
}) {
  if (props.items.length === 0) {
    return null;
  }

  return (
    <>
      <ProfileTable
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
        onTestModel={props.onTestModel}
        canWrite={props.canWrite === true}
        canAdmin={props.canAdmin === true}
      />
      <ProfileCards
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
        onTestModel={props.onTestModel}
        canWrite={props.canWrite === true}
        canAdmin={props.canAdmin === true}
      />
    </>
  );
}

function ProfileTable(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
  readonly onTestModel?: (profileId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  return (
    <div className="models-resource-table-wrap">
      <DataTableRegion caption="Workspace models">
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col">Provider</th>
            <th scope="col">Status</th>
            <th scope="col">Version</th>
            <th scope="col">Usage</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {props.items.map((item) => (
              <motion.tr
                key={item.profileId}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <td>
                  <div className="models-profile-name-cell">
                    <Link to={`/models/${item.profileId}`}>{item.name}</Link>
                    {item.model !== undefined ? (
                      <span className="models-profile-model-id mono">
                        {item.model}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td>
                  {item.provider !== undefined ? (
                    <span className="models-provider-cell">
                      <ProviderLogo
                        provider={item.provider}
                        size="sm"
                        className="models-provider-cell-icon"
                      />
                      {formatModelProviderLabel(item.provider)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <ModelStatusBadge
                    status={item.status}
                    lastVerifiedLabel={item.lastVerifiedLabel}
                  />
                </td>
                <td>{formatModelListVersionLabel(item)}</td>
                <td>{item.usageLabel ?? "—"}</td>
                <td>
                  <RowAction
                    item={item}
                    onCompleteSetup={props.onCompleteSetup}
                    onTestModel={props.onTestModel}
                    canWrite={props.canWrite}
                    canAdmin={props.canAdmin}
                  />
                </td>
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </DataTableRegion>
    </div>
  );
}

function ProfileCards(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
  readonly onTestModel?: (profileId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  return (
    <ul className="models-resource-card-list" aria-label="Workspace models">
      {props.items.map((item) => (
        <li key={item.profileId} className="models-resource-card">
          <div className="models-resource-card-head">
            <Link
              className="models-resource-card-title"
              to={`/models/${item.profileId}`}
            >
              {item.name}
            </Link>
            <ModelStatusBadge
              status={item.status}
              lastVerifiedLabel={item.lastVerifiedLabel}
            />
          </div>
          <dl className="models-resource-card-meta">
            <div>
              <dt>Provider</dt>
              <dd>
                {item.provider !== undefined ? (
                  <span className="models-provider-cell">
                    <ProviderLogo
                      provider={item.provider}
                      size="sm"
                      className="models-provider-cell-icon"
                    />
                    {formatModelProviderLabel(item.provider)}
                  </span>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd className="mono">{item.model ?? "—"}</dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd>{formatModelListVersionLabel(item)}</dd>
            </div>
            <div>
              <dt>Usage</dt>
              <dd>{item.usageLabel ?? "—"}</dd>
            </div>
          </dl>
          <RowAction
            item={item}
            onCompleteSetup={props.onCompleteSetup}
            onTestModel={props.onTestModel}
            canWrite={props.canWrite}
            canAdmin={props.canAdmin}
          />
        </li>
      ))}
    </ul>
  );
}

function ModelStatusBadge(props: {
  readonly status: ModelOperationalStatus;
  readonly lastVerifiedLabel?: string;
}) {
  return (
    <span className="models-status-cell">
      <span
        className={`models-status-pill models-status-pill-${props.status}`}
        data-status={props.status}
      >
        {describeModelOperationalStatus(props.status)}
      </span>
      {props.lastVerifiedLabel !== undefined ? (
        <span className="models-status-meta muted">
          {props.lastVerifiedLabel}
        </span>
      ) : null}
    </span>
  );
}

function RowAction(props: {
  readonly item: ModelsProfileListItem;
  readonly onCompleteSetup: (profileId: string) => void;
  readonly onTestModel?: (profileId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  const label = describeModelOperationalListAction(props.item.status);
  const testIcon =
    props.item.status === "test_failed" ? (
      <RotateCw size={14} strokeWidth={2} aria-hidden="true" />
    ) : props.item.status === "not_verified" ? (
      <Activity size={14} strokeWidth={2} aria-hidden="true" />
    ) : null;
  const primary =
    props.item.status === "incomplete" ? (
      <Button
        type="button"
        variant="secondary"
        className="models-row-action button-compact models-row-action-with-icon"
        onClick={() => props.onCompleteSetup(props.item.profileId)}
      >
        {label}
      </Button>
    ) : props.item.status === "not_verified" ||
      props.item.status === "test_failed" ? (
      <Button
        type="button"
        variant="secondary"
        className="models-row-action button-compact models-row-action-with-icon"
        disabled={props.onTestModel === undefined}
        onClick={() => props.onTestModel?.(props.item.profileId)}
      >
        {testIcon}
        {label}
      </Button>
    ) : (
      <LinkButton
        variant="secondary"
        className="models-row-action"
        to={`/models/${props.item.profileId}`}
      >
        {label}
      </LinkButton>
    );
  return (
    <div className="models-row-actions">
      {primary}
      <ModelLifecycleMenu
        kind="model"
        id={props.item.profileId}
        name={props.item.name}
        providerId={props.item.provider}
        resourceDetail={
          props.item.model !== undefined
            ? `${props.item.model}${props.item.versionNumber !== undefined ? ` · Version ${String(props.item.versionNumber)}` : ""}`
            : undefined
        }
        lifecycleStatus={props.item.lifecycleStatus}
        canWrite={props.canWrite}
        canAdmin={props.canAdmin}
        deletable={props.item.deletable === true}
        manageTo={`/models/${props.item.profileId}`}
        includeManageLink={props.item.status !== "ready"}
      />
    </div>
  );
}
