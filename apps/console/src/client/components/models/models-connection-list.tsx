import { Link } from "react-router-dom";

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
}

export function ModelsConnectionList(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
}) {
  return (
    <>
      <ConnectionTable
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
      />
      <ConnectionCards
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
      />
    </>
  );
}

function ConnectionTable(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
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
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {props.items.map((item) => (
            <tr key={item.connectionId}>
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
              <td>
                <ConnectionRowAction
                  item={item}
                  onCompleteSetup={props.onCompleteSetup}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </DataTableRegion>
    </div>
  );
}

function ConnectionCards(props: {
  readonly items: readonly ModelsConnectionListItem[];
  readonly onCompleteSetup: (connectionId: string) => void;
}) {
  return (
    <ul className="models-resource-card-list" aria-label="Provider connections">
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
          </dl>
          <ConnectionRowAction
            item={item}
            onCompleteSetup={props.onCompleteSetup}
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
}) {
  const label = describeConnectionListActionLabel(props.item.status);
  if (label === "Complete setup") {
    return (
      <Button
        type="button"
        variant="primary"
        className="models-row-action"
        onClick={() => props.onCompleteSetup(props.item.connectionId)}
      >
        {label}
      </Button>
    );
  }
  return (
    <LinkButton
      variant="secondary"
      className="models-row-action"
      to={`/models/connections/${props.item.connectionId}`}
    >
      {label}
    </LinkButton>
  );
}
