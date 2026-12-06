import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";

export function OsvaMotionProvider(props: { readonly children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.2 }}>
      {props.children}
    </MotionConfig>
  );
}
