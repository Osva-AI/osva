import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export function WizardStepTransition(props: {
  readonly stepKey: string;
  readonly direction: 1 | -1;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");

  const measure = useCallback(() => {
    const inner = bodyRef.current?.firstElementChild as HTMLElement | null;
    if (inner === null) {
      return;
    }
    const nextHeight = inner.getBoundingClientRect().height;
    if (reduceMotion) {
      setHeight("auto");
      return;
    }
    setHeight(nextHeight);
  }, [reduceMotion]);

  useLayoutEffect(() => {
    measure();
  }, [props.stepKey, measure]);

  return (
    <motion.div
      className={`models-setup-dialog-body-shell${props.className !== undefined ? ` ${props.className}` : ""}`}
      animate={{ height: height === "auto" ? "auto" : height }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { duration: 0.32, ease: [0.22, 1, 0.36, 1] }
      }
      onAnimationComplete={() => {
        if (!reduceMotion) {
          setHeight("auto");
        }
      }}
    >
      <div ref={bodyRef} className="models-setup-dialog-body-inner">
        <AnimatePresence mode="wait" custom={props.direction} initial={false}>
          <motion.div
            key={props.stepKey}
            className="models-setup-step-panel"
            custom={props.direction}
            variants={{
              enter: (direction: number) => ({
                opacity: 0,
                x: direction >= 0 ? 8 : -8,
              }),
              center: { opacity: 1, x: 0 },
              exit: (direction: number) => ({
                opacity: 0,
                x: direction >= 0 ? -6 : 6,
              }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
            }
            onAnimationComplete={measure}
          >
            {props.children}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
