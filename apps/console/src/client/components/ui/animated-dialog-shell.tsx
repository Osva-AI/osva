import { AnimatePresence, motion } from "motion/react";
import type { ReactNode, Ref } from "react";

const PANEL_ENTER = { opacity: 0, scale: 0.97, y: 12 };
const PANEL_ACTIVE = { opacity: 1, scale: 1, y: 0 };
const PANEL_EXIT = { opacity: 0, scale: 0.98, y: 6 };

const OVERLAY_ENTER = { opacity: 0 };
const OVERLAY_ACTIVE = { opacity: 1 };
const OVERLAY_EXIT = { opacity: 0 };

export function AnimatedDialogRoot(props: {
  readonly open: boolean;
  readonly onOverlayClose?: () => void;
  readonly overlayLabel?: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {props.open ? (
        <div className={`dialog-root ${props.className ?? ""}`.trim()}>
          <motion.button
            type="button"
            className="dialog-overlay"
            aria-label={props.overlayLabel ?? "Close dialog"}
            initial={OVERLAY_ENTER}
            animate={OVERLAY_ACTIVE}
            exit={OVERLAY_EXIT}
            transition={{ duration: 0.17, ease: "easeOut" }}
            onClick={() => props.onOverlayClose?.()}
          />
          {props.children}
        </div>
      ) : null}
    </AnimatePresence>
  );
}

export function AnimatedDialogPanel(props: {
  readonly className?: string;
  readonly children: ReactNode;
  readonly panelRef?: Ref<HTMLDivElement>;
  readonly testId?: string;
  readonly role?: string;
  readonly ariaModal?: boolean;
  readonly ariaLabelledBy?: string;
  readonly ariaDescribedBy?: string;
  readonly tabIndex?: number;
}) {
  return (
    <motion.div
      ref={props.panelRef}
      className={`${props.className ?? "dialog-panel"} dialog-panel-motion`.trim()}
      data-testid={props.testId}
      role={props.role}
      aria-modal={props.ariaModal}
      aria-labelledby={props.ariaLabelledBy}
      aria-describedby={props.ariaDescribedBy}
      tabIndex={props.tabIndex}
      initial={PANEL_ENTER}
      animate={PANEL_ACTIVE}
      exit={PANEL_EXIT}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      {props.children}
    </motion.div>
  );
}
