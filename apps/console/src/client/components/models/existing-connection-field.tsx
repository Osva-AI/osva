import { ChevronDown } from "lucide-react";
import { useId } from "react";

import { formatModelProviderLabel } from "../../lib/model-resource-presentation";
import { ProviderLogo } from "./provider-logo";

export function ExistingConnectionField(props: {
  readonly id: string;
  readonly label?: string;
  readonly value: string;
  readonly connections: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly provider: string;
    readonly key: string;
  }>;
  readonly onChange: (connectionId: string) => void;
  readonly versionLabel?: string;
  readonly credentialHint?: string;
}) {
  const labelId = useId();
  const selected = props.connections.find((c) => c.id === props.value);
  const meta = selected
    ? [
        props.versionLabel,
        props.credentialHint,
        formatModelProviderLabel(selected.provider),
      ]
        .filter((part) => part !== undefined && part.length > 0)
        .join(" · ")
    : undefined;

  return (
    <div className="models-existing-connection-field field">
      <label id={labelId} htmlFor={props.id} className="field-label">
        {props.label ?? "Provider connection"}
      </label>
      <div className="models-existing-connection-control">
        {selected !== undefined ? (
          <ProviderLogo
            provider={selected.provider}
            size="md"
            className="models-existing-connection-logo"
          />
        ) : null}
        <select
          id={props.id}
          className="ui-control models-existing-connection-native"
          value={props.value}
          aria-labelledby={labelId}
          onChange={(event) => props.onChange(event.target.value)}
        >
          <option value="">Select connection…</option>
          {props.connections.map((connection) => (
            <option key={connection.id} value={connection.id}>
              {connection.name} ({formatModelProviderLabel(connection.provider)}
              )
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          strokeWidth={2}
          className="models-existing-connection-chevron"
          aria-hidden="true"
        />
      </div>
      {selected !== undefined && meta !== undefined ? (
        <p className="models-existing-connection-meta muted">{meta}</p>
      ) : null}
    </div>
  );
}
