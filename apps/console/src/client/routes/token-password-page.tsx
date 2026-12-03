import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";

import { AuthAdminGuidance } from "../components/auth/auth-admin-guidance";
import {
  AuthCompactBrandLockup,
  AuthLayout,
} from "../components/auth/auth-layout";
import { AuthFormHeader } from "../components/auth/auth-form-header";
import { AuthSuccessState } from "../components/auth/auth-success-state";
import { PasswordField } from "../components/auth/password-field";
import { PasswordRequirements } from "../components/auth/password-requirements";
import { Button } from "../components/ui/button";
import { InlineMessage } from "../components/ui/inline-message";
import {
  clearFragmentTokenFromHistory,
  readFragmentToken,
} from "../lib/fragment-token";
import { passwordMeetsPolicy } from "../lib/human-password-policy";
import { consoleFetch, ConsoleApiError } from "../lib/console-api";

type TokenFlow = "setup" | "recovery";

export function SetupPage() {
  return (
    <TokenPasswordForm
      flow="setup"
      title="Activate your account"
      description="Use the one-time setup token provided by your administrator to activate your OSVA account."
      tokenLabel="Setup token"
      submitLabel="Activate account"
      successTitle="Account activated"
      successDescription="Your password is set. Sign in with your email and new password."
    />
  );
}

export function RecoveryPage() {
  return (
    <TokenPasswordForm
      flow="recovery"
      title="Reset your password"
      description="Enter the one-time recovery token provided by your administrator."
      tokenLabel="Recovery token"
      sessionWarning="Resetting your password will sign you out of all existing sessions."
      submitLabel="Reset password"
      successTitle="Password reset complete"
      successDescription="Sign in with your email and new password."
    />
  );
}

function TokenPasswordForm(props: {
  readonly flow: TokenFlow;
  readonly title: string;
  readonly description: string;
  readonly tokenLabel: string;
  readonly sessionWarning?: string;
  readonly submitLabel: string;
  readonly successTitle: string;
  readonly successDescription: string;
}) {
  const location = useLocation();
  const [token, setToken] = useState(() => readFragmentToken(location.hash));
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (
      token.length > 0 ||
      readFragmentToken(window.location.hash).length > 0
    ) {
      clearFragmentTokenFromHistory();
    }
  }, [token]);

  const mismatch =
    confirmTouched &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError(undefined);
    setConfirmTouched(true);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!passwordMeetsPolicy(password)) {
      setError("Password does not meet the minimum requirements.");
      return;
    }
    setSubmitting(true);
    try {
      const path =
        props.flow === "setup"
          ? "/api/v1/auth/setup/complete"
          : "/api/v1/auth/recovery/complete";
      await consoleFetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      setToken("");
      setPassword("");
      setConfirmPassword("");
      setComplete(true);
    } catch (submitError) {
      if (submitError instanceof ConsoleApiError) {
        setError(
          submitError.status === 400
            ? "This token is invalid, expired, or already used."
            : submitError.status >= 500
              ? "The control plane is unavailable. Try again shortly."
              : submitError.message,
        );
      } else {
        setError("Request failed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
      <div className="auth-form-panel">
        {complete ? (
          <AuthSuccessState
            title={props.successTitle}
            description={props.successDescription}
          />
        ) : (
          <>
            <AuthFormHeader
              title={props.title}
              description={props.description}
            />
            {props.sessionWarning !== undefined ? (
              <InlineMessage tone="warning">
                {props.sessionWarning}
              </InlineMessage>
            ) : null}
            <form
              className="auth-form"
              onSubmit={(event) => void onSubmit(event)}
            >
              <PasswordField
                label={props.tokenLabel}
                name="token"
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                required
              />
              <PasswordField
                label="New password"
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <PasswordRequirements password={password} />
              <PasswordField
                label="Confirm new password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                error={mismatch ? "Passwords do not match." : undefined}
                onChange={(event) => setConfirmPassword(event.target.value)}
                onBlur={() => setConfirmTouched(true)}
                required
              />
              {error !== undefined && !mismatch ? (
                <InlineMessage tone="error">{error}</InlineMessage>
              ) : null}
              <Button
                type="submit"
                variant="primary"
                className="auth-form-submit"
                loading={submitting}
                disabled={submitting}
              >
                {props.submitLabel}
              </Button>
            </form>
            <AuthAdminGuidance flow={props.flow} />
            <p className="auth-links">
              <Link to="/login">Back to sign in</Link>
            </p>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
