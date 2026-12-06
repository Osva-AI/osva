import type {
  ModelProviderOperatorActionId,
  OperatorGuidance,
} from "../../lib/operator-diagnostics";
import { Button } from "../ui/button";

interface OperatorGuidancePanelProps {
  readonly guidance: OperatorGuidance;
  readonly testId?: string;
  readonly onOperatorAction?: (action: ModelProviderOperatorActionId) => void;
}

export function OperatorGuidancePanel({
  guidance,
  testId,
  onOperatorAction,
}: OperatorGuidancePanelProps) {
  const role =
    guidance.severity === "error"
      ? "alert"
      : guidance.severity === "warning"
        ? "status"
        : "status";

  return (
    <aside
      className={`operator-guidance operator-guidance-${guidance.severity}`}
      role={role}
      aria-live={guidance.severity === "error" ? "assertive" : "polite"}
      data-testid={testId}
    >
      <strong>{guidance.title}</strong>
      <p>{guidance.explanation}</p>
      {guidance.nextSteps.length > 0 ? (
        <ul>
          {guidance.nextSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      ) : null}
      {guidance.recoverable === false ? (
        <p className="muted">This attempt is not automatically recoverable.</p>
      ) : null}
      {guidance.actions !== undefined &&
      guidance.actions.length > 0 &&
      onOperatorAction !== undefined ? (
        <div className="models-connectivity-result-actions">
          {guidance.actions.map((action) => (
            <Button
              key={action.id}
              type="button"
              variant="secondary"
              onClick={() => onOperatorAction(action.id)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
    </aside>
  );
}
