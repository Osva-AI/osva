import { useId, useState, type InputHTMLAttributes } from "react";

function describedBy(hintId?: string, errorId?: string): string | undefined {
  const ids = [hintId, errorId].filter(
    (value): value is string => value !== undefined && value.length > 0,
  );
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export interface PasswordFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "type"
> {
  readonly id?: string;
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required?: boolean;
  readonly showRequiredBadge?: boolean;
}

export function PasswordField({
  id,
  label,
  hint,
  error,
  required,
  showRequiredBadge = false,
  className,
  autoComplete,
  ...inputProps
}: PasswordFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = hint !== undefined ? `${fieldId}-hint` : undefined;
  const errorId = error !== undefined ? `${fieldId}-error` : undefined;
  const [visible, setVisible] = useState(false);

  return (
    <div className={`field${error !== undefined ? " is-invalid" : ""}`}>
      <label htmlFor={fieldId} className="field-label">
        {label}
        {required && showRequiredBadge ? (
          <span className="field-badge field-badge-required">Required</span>
        ) : null}
        {required ? <span className="visually-hidden">(required)</span> : null}
      </label>
      {hint !== undefined ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      <div className="password-field-control">
        <input
          id={fieldId}
          type={visible ? "text" : "password"}
          className={`ui-control${className !== undefined ? ` ${className}` : ""}`}
          aria-invalid={error !== undefined ? true : undefined}
          aria-describedby={describedBy(hintId, errorId)}
          required={required}
          aria-required={required ? true : undefined}
          autoComplete={autoComplete}
          {...inputProps}
        />
        <button
          type="button"
          className="password-field-toggle"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => {
            setVisible((current) => !current);
          }}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
      {error !== undefined ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function EyeIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 3l18 18M10.5 10.7A3 3 0 0 0 12 15a3 3 0 0 0 2.2-.9M7.2 7.4A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a13.3 13.3 0 0 1-3.5 4.5M5.2 5.8C3.3 7.2 2 9 2 9s3.5 7 10 7c1.5 0 2.9-.3 4.2-.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
