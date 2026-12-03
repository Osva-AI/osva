import { evaluatePasswordRequirements } from "../../lib/human-password-policy";

export function PasswordRequirements({
  password,
}: {
  readonly password: string;
}) {
  const requirements = evaluatePasswordRequirements(password);
  return (
    <ul className="auth-password-requirements" aria-live="polite">
      {requirements.map((requirement) => (
        <li
          key={requirement.id}
          className={requirement.met ? "is-met" : "is-unmet"}
        >
          <span className="auth-requirement-marker" aria-hidden="true">
            {requirement.met ? "✓" : "○"}
          </span>
          {requirement.label}
        </li>
      ))}
    </ul>
  );
}
