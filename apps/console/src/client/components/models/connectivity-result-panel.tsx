import { AlertCircle, CircleCheck, CircleX, Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type {
  ModelProviderOperatorActionId,
  OperatorGuidance,
} from "../../lib/operator-diagnostics";
import { Button } from "../ui/button";

export function ConnectivityResultPanel(props: {
  readonly outcome: "not_tested" | "testing" | "passed" | "failed";
  readonly testPending: boolean;
  readonly guidance?: OperatorGuidance;
  readonly testedAtLabel?: string;
  readonly testId?: string;
  readonly onOperatorAction?: (action: ModelProviderOperatorActionId) => void;
}) {
  const reduceMotion = useReducedMotion();
  const pending = props.outcome === "testing" || props.testPending;

  if (pending) {
    return (
      <div
        className="models-connectivity-result models-connectivity-result--pending"
        role="status"
      >
        <Loader2
          size={20}
          strokeWidth={2}
          className="models-connectivity-result-spinner"
          aria-hidden="true"
        />
        <div className="models-connectivity-result-copy">
          <p className="models-connectivity-result-title">
            Testing connectivity
          </p>
          <p className="models-connectivity-result-detail muted">
            Sending a small inference request through OSVA…
          </p>
        </div>
      </div>
    );
  }

  if (props.outcome === "passed") {
    const title = props.guidance?.title ?? "Model connection verified";
    const detail =
      props.guidance?.explanation ??
      "Provider responded successfully for this model.";
    return (
      <div
        className="models-connectivity-result models-connectivity-result--success"
        role="status"
      >
        <motion.span
          className="models-connectivity-result-icon-wrap"
          initial={reduceMotion ? false : { scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden="true"
        >
          <CircleCheck size={22} strokeWidth={2} />
        </motion.span>
        <div className="models-connectivity-result-copy">
          <p className="models-connectivity-result-title">{title}</p>
          <p className="models-connectivity-result-detail muted">{detail}</p>
          {props.testedAtLabel !== undefined ? (
            <p className="models-connectivity-result-meta muted">
              {props.testedAtLabel}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (props.outcome === "failed") {
    const title = props.guidance?.title ?? "Connectivity test failed";
    const detail =
      props.guidance?.explanation ??
      "Review credentials and model settings, then retry.";
    return (
      <div
        className="models-connectivity-result models-connectivity-result--error"
        role="alert"
        data-testid={props.testId}
      >
        <span
          className="models-connectivity-result-icon-wrap"
          aria-hidden="true"
        >
          <CircleX size={22} strokeWidth={2} />
        </span>
        <div className="models-connectivity-result-copy">
          <p className="models-connectivity-result-title">{title}</p>
          <p className="models-connectivity-result-detail muted">{detail}</p>
          {props.guidance !== undefined &&
          props.guidance.nextSteps.length > 0 ? (
            <ul className="models-connectivity-result-steps">
              {props.guidance.nextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          ) : null}
          {props.testedAtLabel !== undefined ? (
            <p className="models-connectivity-result-meta muted">
              {props.testedAtLabel}
            </p>
          ) : null}
          <OperatorActionRow
            guidance={props.guidance}
            onOperatorAction={props.onOperatorAction}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="models-connectivity-result models-connectivity-result--neutral"
      role="status"
    >
      <span className="models-connectivity-result-icon-wrap" aria-hidden="true">
        <AlertCircle size={20} strokeWidth={2} />
      </span>
      <div className="models-connectivity-result-copy">
        <p className="models-connectivity-result-title">Not tested yet</p>
        <p className="models-connectivity-result-detail muted">
          Run a connectivity test before finishing, or continue without
          verification.
        </p>
      </div>
    </div>
  );
}

function OperatorActionRow(props: {
  readonly guidance?: OperatorGuidance;
  readonly onOperatorAction?: (action: ModelProviderOperatorActionId) => void;
}) {
  if (
    props.guidance?.actions === undefined ||
    props.guidance.actions.length === 0 ||
    props.onOperatorAction === undefined
  ) {
    return null;
  }
  return (
    <div className="models-connectivity-result-actions">
      {props.guidance.actions.map((action) => (
        <Button
          key={action.id}
          type="button"
          variant="secondary"
          onClick={() => props.onOperatorAction?.(action.id)}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}
