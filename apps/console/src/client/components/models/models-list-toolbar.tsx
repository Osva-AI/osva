import {
  ModelsIconProvider,
  ModelsIconRefresh,
  ModelsIconSearch,
} from "./models-ui-icons";
import { MODEL_PROVIDER_OPTIONS } from "../../lib/model-guided-setup";

export function ModelsListToolbar(props: {
  readonly search: string;
  readonly onSearchChange: (value: string) => void;
  readonly searchPlaceholder?: string;
  readonly searchLabel?: string;
  readonly providerFilter: string;
  readonly onProviderFilterChange: (value: string) => void;
  readonly onRefresh: () => void;
  readonly refreshing?: boolean;
  readonly showProviderFilter?: boolean;
  readonly lifecycleFilter?: "ACTIVE" | "ARCHIVED" | "ALL";
  readonly onLifecycleFilterChange?: (
    value: "ACTIVE" | "ARCHIVED" | "ALL",
  ) => void;
}) {
  return (
    <div
      className="models-list-toolbar"
      role="search"
      aria-label="Filter models"
    >
      <label className="models-list-toolbar-search">
        <ModelsIconSearch className="models-list-toolbar-icon" />
        <span className="visually-hidden">
          {props.searchLabel ?? "Search models"}
        </span>
        <input
          type="search"
          className="ui-control"
          value={props.search}
          placeholder={props.searchPlaceholder ?? "Search models"}
          onChange={(event) => props.onSearchChange(event.target.value)}
        />
      </label>
      {props.showProviderFilter !== false ? (
        <label className="models-list-toolbar-select">
          <ModelsIconProvider className="models-list-toolbar-icon" />
          <span className="visually-hidden">Filter by provider</span>
          <select
            className="ui-control"
            value={props.providerFilter}
            onChange={(event) =>
              props.onProviderFilterChange(event.target.value)
            }
          >
            <option value="">All providers</option>
            {MODEL_PROVIDER_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {props.onLifecycleFilterChange !== undefined ? (
        <label className="models-list-toolbar-select">
          <span className="visually-hidden">Filter by lifecycle</span>
          <select
            id="models-lifecycle-filter"
            className="ui-control"
            value={props.lifecycleFilter ?? "ACTIVE"}
            onChange={(event) =>
              props.onLifecycleFilterChange?.(
                event.target.value as "ACTIVE" | "ARCHIVED" | "ALL",
              )
            }
          >
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
            <option value="ALL">All</option>
          </select>
        </label>
      ) : null}
      <button
        type="button"
        className="button models-list-toolbar-refresh"
        data-testid="models-list-refresh"
        onClick={props.onRefresh}
        disabled={props.refreshing}
      >
        <ModelsIconRefresh className="models-list-toolbar-icon" />
        Refresh
      </button>
    </div>
  );
}
