import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId, useState, type ReactNode } from "react";

export function AdvancedSettingsDisclosure(props: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly label?: string;
  readonly description?: string;
}) {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const panelId = useId();
  const title = props.label ?? "Advanced settings";
  const description =
    props.description ?? "Configuration version and technical options";
  const rootClass = [
    "models-advanced-disclosure",
    "models-setup-advanced",
    open ? "is-open" : "",
    props.className,
  ]
    .filter((part) => part !== undefined && part.length > 0)
    .join(" ");

  return (
    <div className={rootClass}>
      <button
        type="button"
        className="models-advanced-disclosure-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <SlidersHorizontal
          size={18}
          strokeWidth={1.85}
          className="models-advanced-disclosure-icon"
          aria-hidden="true"
        />
        <span className="models-advanced-disclosure-heading">
          <span className="models-advanced-disclosure-title">{title}</span>
          <span className="models-advanced-disclosure-subtitle muted">
            {description}
          </span>
        </span>
        <motion.span
          className="models-advanced-disclosure-chevron-wrap"
          animate={{ rotate: open ? 180 : 0 }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
          }
          aria-hidden="true"
        >
          <ChevronDown size={16} strokeWidth={2} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            id={panelId}
            className="models-advanced-disclosure-panel"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={
              reduceMotion
                ? { height: 0, opacity: 0 }
                : { height: 0, opacity: 0 }
            }
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
            }
          >
            <div className="models-advanced-disclosure-body">
              {props.children}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
