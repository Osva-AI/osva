import type { ReactNode } from "react";

import { LinkButton } from "../ui/button";

export interface AuthSuccessStateProps {
  readonly title: string;
  readonly description: string;
  readonly primaryAction?: ReactNode;
}

export function AuthSuccessState({
  title,
  description,
  primaryAction,
}: AuthSuccessStateProps) {
  return (
    <div className="auth-success-state" role="status">
      <SuccessIcon />
      <h2>{title}</h2>
      <p>{description}</p>
      {primaryAction ?? (
        <LinkButton to="/login" variant="primary" className="auth-form-submit">
          Sign in
        </LinkButton>
      )}
    </div>
  );
}

function SuccessIcon() {
  return (
    <div className="auth-success-icon" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
        <circle
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M8 12.2 10.8 15 16 9"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
