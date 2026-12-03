import type { ReactNode } from "react";

export interface AuthFormHeaderProps {
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
}

export function AuthFormHeader({
  title,
  description,
  children,
}: AuthFormHeaderProps) {
  return (
    <header className="auth-form-header">
      <h1>{title}</h1>
      {description !== undefined ? <p>{description}</p> : null}
      {children}
    </header>
  );
}
