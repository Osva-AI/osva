import { AnimatePresence, motion } from "motion/react";
import { Link } from "react-router-dom";

import { ModelLifecycleMenu } from "./model-lifecycle-controls";
import { Button, LinkButton } from "../ui/button";
import { DataTableRegion } from "../ui/data-table-region";
import { ProviderLogo } from "./provider-logo";
import type { ConnectionConfigurationStatus } from "../../lib/model-guided-setup";
import {
  describeConnectionConfigurationStatus,
  describeConnectionListActionLabel,
  formatConnectionListVersionLabel,
} from "../../lib/model-guided-setup";
import { formatModelProviderLabel } from "../../lib/model-resource-presentation";

export interface ModelsConnectionListItem {
  readonly connectionId: string;
  readonly name: string;
  readonly provider: string;
  readonly status: ConnectionConfigurationStatus;
  readonly latestVersion?: number;
  readonly versionCount: number;
  readonly lifecycleStatus?: "ACTIVE" | "ARCHIVED";
  readonly usageLabel?: string;
  readonly deletable?: boolean;
}

export function ModelsConnectionList(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
  readonly canWrite?: boolean;
  readonly canAdmin?: boolean;
}) {
  return (
    <>
      <ConnectionTable
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
        canWrite={props.canWrite === true}
        canAdmin={props.canAdmin === true}
      />
      <ConnectionCards
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
        canWrite={props.canWrite === true}
        canAdmin={props.canAdmin === true}
      />
    </>
  );
}

function ConnectionTable(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  return (
    <div className="models-resource-table-wrap">
      <DataTableRegion caption="Model provider connections">
        <thead>
          <tr>
            <th scope="col">Name</th>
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
                key={item.connectionId}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <td>
                  <Link to={`/models/connections/${item.connectionId}`}>
                    {item.name}
                  </Link>
                </td>
                <td>
                  <span className="models-provider-cell">
                    <ProviderLogo
                      provider={item.provider}
                      size="sm"
                      className="models-provider-cell-icon"
                    />
                    {formatModelProviderLabel(item.provider)}
                  </span>
                </td>
                <td>
                  <ConnectionStatusBadge status={item.status} />
                </td>
                <td>{formatConnectionListVersionLabel(item)}</td>
                <td>{item.usageLabel ?? "—"}</td>
                <td>
                  <ConnectionRowAction
                    item={item}
                    onCompleteSetup={props.onCompleteSetup}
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

function ConnectionCards(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  return (
    <ul className="models-resource-card-list" aria-label="AI providers">
      {props.items.map((item) => (
        <li key={item.connectionId} className="models-resource-card">
          <div className="models-resource-card-head">
            <Link
              className="models-resource-card-title"
              to={`/models/connections/${item.connectionId}`}
            >
              {item.name}
            </Link>
            <ConnectionStatusBadge status={item.status} />
          </div>
          <dl className="models-resource-card-meta">
            <div>
              <dt>Provider</dt>
              <dd>
                <span className="models-provider-cell">
                  <ProviderLogo
                    provider={item.provider}
                    size="sm"
                    className="models-provider-cell-icon"
                  />
                  {formatModelProviderLabel(item.provider)}
                </span>
              </dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd>{formatConnectionListVersionLabel(item)}</dd>
            </div>
            <div>
              <dt>Usage</dt>
              <dd>{item.usageLabel ?? "—"}</dd>
            </div>
          </dl>
          <ConnectionRowAction
            item={item}
            onCompleteSetup={props.onCompleteSetup}
            canWrite={props.canWrite}
            canAdmin={props.canAdmin}
          />
        </li>
      ))}
    </ul>
  );
}

function ConnectionStatusBadge(props: {
  readonly status: ConnectionConfigurationStatus;
}) {
  const pillStatus =
    props.status === "configured" ? "configured" : "incomplete";
  return (
    <span
      className={`models-status-pill models-status-pill-${pillStatus}`}
      data-status={props.status}
    >
      {describeConnectionConfigurationStatus(props.status)}
    </span>
  );
}

function ConnectionRowAction(props: {
  readonly item: ModelsConnectionListItem;
  readonly onCompleteSetup: (connectionId: string) => void;
  readonly canWrite: boolean;
  readonly canAdmin: boolean;
}) {
  const label = describeConnectionListActionLabel(props.item.status);
  const menu = (
    <ModelLifecycleMenu
      kind="connection"
      id={props.item.connectionId}
      name={props.item.name}
      providerId={props.item.provider}
      resourceDetail={formatConnectionListVersionLabel(props.item)}
      lifecycleStatus={props.item.lifecycleStatus}
      canWrite={props.canWrite}
      canAdmin={props.canAdmin}
      deletable={props.item.deletable === true}
      manageTo={`/models/connections/${props.item.connectionId}`}
      includeManageLink={label !== "Manage"}
      extraLinks={[
        {
          label: "Add model",
          to: `/models?connection=${encodeURIComponent(props.item.connectionId)}`,
        },
        {
          label: "Update API key",
          to: `/models/connections/${props.item.connectionId}`,
        },
      ]}
    />
  );
  if (label === "Complete setup") {
    return (
      <div className="models-row-actions">
        <Button
          type="button"
          variant="secondary"
          className="models-row-action button-compact"
          onClick={() => props.onCompleteSetup(props.item.connectionId)}
        >
          {label}
        </Button>
        {menu}
      </div>
    );
  }
  return (
    <div className="models-row-actions">
      <LinkButton
        variant="secondary"
        className="models-row-action"
        to={`/models/connections/${props.item.connectionId}`}
      >
        {label}
      </LinkButton>
      {menu}
    </div>
  );
}
