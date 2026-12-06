import { useId, useMemo, useState } from "react";

import type { DiscoveredProviderModel } from "../../hooks/use-models";
import { ProviderLogo } from "./provider-logo";

export function ProviderModelCombobox(props: {
  readonly provider: string;
  readonly models: readonly DiscoveredProviderModel[];
  readonly value: string;
  readonly onChange: (modelId: string) => void;
  readonly loading: boolean;
  readonly error?: string;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly truncated: boolean;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return props.models;
    }
    return props.models.filter((model) => {
      const name = model.displayName?.toLowerCase() ?? "";
      return model.id.toLowerCase().includes(needle) || name.includes(needle);
    });
  }, [props.models, query]);
  const selected = props.models.find((model) => model.id === props.value);

  return (
    <div className="models-model-combobox">
      <label className="field-label" htmlFor={`${listId}-input`}>
        AI model
      </label>
      <p id={`${listId}-hint`} className="field-hint">
        Search by model name or identifier. A listed model is not a guarantee
        that your account can run it.
      </p>
      <div className="models-model-combobox-row">
        <ProviderLogo provider={props.provider} size="sm" />
        <input
          id={`${listId}-input`}
          className="ui-control"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={`${listId}-hint`}
          value={open ? query : (selected?.displayName ?? props.value)}
          placeholder="Search models"
          onFocus={() => {
            setOpen(true);
            setQuery("");
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) =>
                Math.min(index + 1, Math.max(filtered.length - 1, 0)),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, 0));
            } else if (event.key === "Enter" && open) {
              event.preventDefault();
              const model = filtered[activeIndex];
              if (model !== undefined) {
                props.onChange(model.id);
                setOpen(false);
                setQuery("");
              }
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 150);
          }}
        />
        <button
          type="button"
          className="button button-secondary"
          onClick={props.onRefresh}
          disabled={props.refreshing}
        >
          {props.refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {props.loading ? (
        <p className="muted" role="status">
          Loading models…
        </p>
      ) : null}
      {props.error !== undefined ? (
        <p className="field-error" role="alert">
          {props.error}
        </p>
      ) : null}
      {open ? (
        <ul id={listId} className="models-model-combobox-list" role="listbox">
          {filtered.length === 0 ? (
            <li className="muted" role="status">
              {props.loading ? "Loading models…" : "No matching models."}
            </li>
          ) : (
            filtered.map((model, index) => (
              <li key={model.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={model.id === props.value}
                  className={`models-model-combobox-option${index === activeIndex ? " is-active" : ""}`}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    props.onChange(model.id);
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <span>{model.displayName ?? model.id}</span>
                  {model.displayName !== undefined ? (
                    <span className="mono muted">{model.id}</span>
                  ) : null}
                  {model.capabilities?.includes("generate_text") ? (
                    <span className="muted">Text generation</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
      {selected !== undefined ? (
        <p className="muted" role="status">
          Selected {selected.displayName ?? selected.id}
          {selected.displayName !== undefined ? ` (${selected.id})` : ""}.
        </p>
      ) : null}
      {props.truncated ? (
        <p className="muted" role="status">
          The catalog was shortened. Refresh or enter an identifier under
          Advanced settings.
        </p>
      ) : null}
    </div>
  );
}
