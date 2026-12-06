import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import {
  AnimatedDialogPanel,
  AnimatedDialogRoot,
} from "./animated-dialog-shell";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ModalDialog(props: {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly className?: string;
  readonly closeOnOverlay?: boolean;
  readonly testId?: string;
  readonly hideDefaultHeader?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const panel = panelRef.current;
    const firstFocusable = panel?.querySelector<HTMLElement>(FOCUSABLE);
    firstFocusable?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        props.onClose();
        return;
      }
      if (event.key !== "Tab" || panel === null) {
        return;
      }
      const focusables = [
        ...panel.querySelectorAll<HTMLElement>(FOCUSABLE),
      ].filter((element) => element.offsetParent !== null);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first === undefined || last === undefined) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      lastFocusedRef.current?.focus();
    };
  }, [props.open, props.onClose]);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <AnimatedDialogRoot
      open={props.open}
      onOverlayClose={
        props.closeOnOverlay !== false ? props.onClose : undefined
      }
    >
      <AnimatedDialogPanel
        panelRef={panelRef}
        className={props.className ?? "dialog-panel"}
        testId={props.testId}
        role="dialog"
        ariaModal
        ariaLabelledBy={titleId}
        ariaDescribedBy={
          props.description === undefined ? undefined : descriptionId
        }
      >
        {props.hideDefaultHeader !== true ? (
          <>
            <h2 id={titleId} className="dialog-title">
              {props.title}
            </h2>
            {props.description !== undefined ? (
              <p id={descriptionId} className="dialog-description">
                {props.description}
              </p>
            ) : null}
          </>
        ) : null}
        {props.children}
      </AnimatedDialogPanel>
    </AnimatedDialogRoot>,
    document.body,
  );
}
