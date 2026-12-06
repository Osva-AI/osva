import { Circle, CircleCheck, Link2, Plug } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

const ACCESS_LAYOUT_ID = "provider-access-selection";

export function ProviderAccessOptions(props: {
  readonly name: string;
  readonly useExistingConnection: boolean;
  readonly onUseExistingChange: (useExisting: boolean) => void;
  readonly disabled?: boolean;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <fieldset className="models-provider-access-fieldset">
      <legend className="models-provider-access-legend">Provider access</legend>
      <div className="models-provider-access-options">
        <AccessOptionCard
          layoutId={ACCESS_LAYOUT_ID}
          reduceMotion={reduceMotion}
          selected={props.useExistingConnection}
          disabled={props.disabled}
          name={props.name}
          value="existing"
          onSelect={() => props.onUseExistingChange(true)}
          icon={<Link2 size={20} strokeWidth={1.85} aria-hidden="true" />}
          iconNeutral={false}
          title="Use an existing connection"
          description="Reuse a configured provider and its credentials."
        />
        <AccessOptionCard
          layoutId={ACCESS_LAYOUT_ID}
          reduceMotion={reduceMotion}
          selected={!props.useExistingConnection}
          disabled={props.disabled}
          name={props.name}
          value="new"
          onSelect={() => props.onUseExistingChange(false)}
          icon={<Plug size={20} strokeWidth={1.85} aria-hidden="true" />}
          iconNeutral
          title="Connect a new provider"
          description="Configure a new AI account with an API key."
        />
      </div>
    </fieldset>
  );
}

function AccessOptionCard(props: {
  readonly layoutId: string;
  readonly reduceMotion: boolean | null;
  readonly selected: boolean;
  readonly disabled?: boolean;
  readonly name: string;
  readonly value: string;
  readonly onSelect: () => void;
  readonly icon: ReactNode;
  readonly iconNeutral: boolean;
  readonly title: string;
  readonly description: string;
}) {
  return (
    <label
      className={`models-provider-access-card${props.selected ? " is-selected" : ""}`}
    >
      <input
        type="radio"
        className="models-provider-access-radio"
        name={props.name}
        value={props.value}
        checked={props.selected}
        disabled={props.disabled}
        onChange={() => props.onSelect()}
      />
      <span
        className={`models-provider-access-icon-tile${props.iconNeutral && !props.selected ? " is-neutral" : ""}`}
        aria-hidden="true"
      >
        {props.icon}
      </span>
      <span className="models-provider-access-copy">
        <span className="models-provider-access-title">{props.title}</span>
        <span className="models-provider-access-description">
          {props.description}
        </span>
      </span>
      <span className="models-provider-access-marker" aria-hidden="true">
        {props.selected ? (
          <>
            {props.reduceMotion ? (
              <CircleCheck
                size={20}
                strokeWidth={1.85}
                className="models-provider-access-marker-selected"
              />
            ) : (
              <motion.span
                layoutId={props.layoutId}
                className="models-provider-access-marker-motion"
              >
                <CircleCheck
                  size={20}
                  strokeWidth={1.85}
                  className="models-provider-access-marker-selected"
                />
              </motion.span>
            )}
          </>
        ) : (
          <Circle size={20} strokeWidth={1.85} className="muted" />
        )}
      </span>
    </label>
  );
}
