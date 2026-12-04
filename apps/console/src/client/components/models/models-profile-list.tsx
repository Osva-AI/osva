import { Link } from "react-router-dom";

import { Button, LinkButton } from "../ui/button";
import { DataTableRegion } from "../ui/data-table-region";
import { ProviderLogo } from "./provider-logo";
import type { ModelConfigurationStatus } from "../../lib/model-guided-setup";
import {
  describeModelConfigurationStatus,
  describeProfileListActionLabel,
  formatModelListVersionLabel,
} from "../../lib/model-guided-setup";
import { formatModelProviderLabel } from "../../lib/model-resource-presentation";

export interface ModelsProfileListItem {
  readonly profileId: string;
  readonly name: string;
  readonly provider?: string;
  readonly model?: string;
  readonly status: ModelConfigurationStatus;
  readonly versionNumber?: number;
  readonly versionCount: number;
}

export function ModelsProfileList(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
}) {
  if (props.items.length === 0) {
    return null;
  }

  return (
    <>
      <ProfileTable
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
      />
      <ProfileCards
        items={props.items}
        onCompleteSetup={props.onCompleteSetup}
      />
    </>
  );
}

function ProfileTable(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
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
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {props.items.map((item) => (
            <tr key={item.profileId}>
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
                <ModelStatusBadge status={item.status} />
              </td>
              <td>{formatModelListVersionLabel(item)}</td>
              <td>
                <RowAction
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

function ProfileCards(props: {
  readonly items: readonly ModelsProfileListItem[];
  readonly onCompleteSetup: (profileId: string) => void;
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
            <ModelStatusBadge status={item.status} />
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
          </dl>
          <RowAction item={item} onCompleteSetup={props.onCompleteSetup} />
        </li>
      ))}
    </ul>
  );
}

function ModelStatusBadge(props: {
  readonly status: ModelConfigurationStatus;
}) {
  return (
    <span
      className={`models-status-pill models-status-pill-${props.status}`}
      data-status={props.status}
    >
      {describeModelConfigurationStatus(props.status)}
    </span>
  );
}

function RowAction(props: {
  readonly item: ModelsProfileListItem;
  readonly onCompleteSetup: (profileId: string) => void;
}) {
  const label = describeProfileListActionLabel(props.item.status);
  if (label === "Complete setup") {
    return (
      <Button
        type="button"
        variant="primary"
        className="models-row-action"
        onClick={() => props.onCompleteSetup(props.item.profileId)}
      >
        {label}
      </Button>
    );
  }
  return (
    <LinkButton
      variant="secondary"
      className="models-row-action"
      to={`/models/${props.item.profileId}`}
    >
      {label}
    </LinkButton>
  );
}
