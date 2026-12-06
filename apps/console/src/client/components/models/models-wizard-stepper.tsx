import { Check } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

export type WizardStepVisual = "complete" | "current" | "upcoming";

export function ModelsWizardStepper(props: {
  readonly steps: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
  }>;
  readonly currentStepId: string;
  readonly getVisual: (stepId: string, index: number) => WizardStepVisual;
}) {
  const currentIndex = props.steps.findIndex(
    (s) => s.id === props.currentStepId,
  );
  const progress =
    props.steps.length <= 1
      ? 0
      : (Math.max(0, currentIndex) / (props.steps.length - 1)) * 100;
  const reduceMotion = useReducedMotion();

  return (
    <nav className="models-wizard-stepper" aria-label="Model setup progress">
      <ol className="models-wizard-stepper-list">
        <div className="models-wizard-stepper-track" aria-hidden="true">
          <motion.div
            className="models-wizard-stepper-track-fill"
            initial={false}
            animate={{ width: `${String(progress)}%` }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.25, ease: [0.22, 1, 0.36, 1] }
            }
          />
        </div>
        {props.steps.map((setupStep, index) => {
          const visual = props.getVisual(setupStep.id, index);
          return (
            <li
              key={setupStep.id}
              className={`models-wizard-stepper-step is-${visual}`}
              aria-current={visual === "current" ? "step" : undefined}
            >
              <span className="models-wizard-stepper-circle" aria-hidden="true">
                {visual === "complete" ? (
                  <Check size={16} strokeWidth={2.25} />
                ) : (
                  index + 1
                )}
              </span>
              <span className="models-wizard-stepper-label">
                {setupStep.title}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
