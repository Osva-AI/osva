export interface AuthAdminGuidanceProps {
  readonly flow: "setup" | "recovery";
}

export function AuthAdminGuidance({ flow }: AuthAdminGuidanceProps) {
  const command =
    flow === "setup" ? "pnpm identity:bootstrap" : "pnpm identity:recover";
  const alias =
    flow === "setup"
      ? "pnpm db:identity-bootstrap"
      : "pnpm db:identity-recover";

  return (
    <details className="auth-admin-guidance">
      <summary>Administrator token guidance</summary>
      <div className="auth-admin-guidance-body">
        <p>
          Operators issue one-time tokens from the host environment. Tokens are
          printed to stdout only and are not stored in audit logs.
        </p>
        <p>
          First-time install bootstrap: <code>{command}</code> (alias{" "}
          <code>{alias}</code>).
        </p>
        <p>
          Lifecycle details: repository docs{" "}
          <code>docs/architecture/HUMAN_AUTHENTICATION.md</code>.
        </p>
      </div>
    </details>
  );
}
