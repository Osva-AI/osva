import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { AuthenticatedLoginRouter } from "../components/auth/authenticated-login-router";
import {
  AuthCompactBrandLockup,
  AuthLayout,
} from "../components/auth/auth-layout";
import { AuthFormHeader } from "../components/auth/auth-form-header";
import { AuthSecondaryNav } from "../components/auth/auth-secondary-nav";
import { PasswordField } from "../components/auth/password-field";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button } from "../components/ui/button";
import { TextField } from "../components/ui/field";
import { InlineMessage } from "../components/ui/inline-message";
import { useAuth } from "../context/auth-context";
import { consoleFetch, ConsoleApiError } from "../lib/console-api";
import { sanitizeReturnPath } from "../lib/return-path";

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  const returnTo = sanitizeReturnPath(searchParams.get("returnTo"));

  if (auth.sessionQuery.isLoading) {
    return (
      <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
        <div className="auth-form-panel auth-form-panel-loading">
          <LoadingBlock label="Checking session…" />
        </div>
      </AuthLayout>
    );
  }

  if (auth.isAuthenticated) {
    return <AuthenticatedLoginRouter returnTo={returnTo} />;
  }

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setError(undefined);
    try {
      await consoleFetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      setPassword("");
      await auth.sessionQuery.refetch();
      await auth.refetchWorkspaces();
      const workspaces = await consoleFetch<{
        workspaces: { workspaceId: string }[];
      }>("/api/v1/auth/workspaces");
      if (workspaces.workspaces.length === 0) {
        navigate("/overview", { replace: true });
        return;
      }
      if (workspaces.workspaces.length === 1) {
        auth.selectWorkspace(workspaces.workspaces[0]!.workspaceId);
        navigate(returnTo ?? "/overview", { replace: true });
        return;
      }
      navigate(
        returnTo
          ? `/select-workspace?returnTo=${encodeURIComponent(returnTo)}`
          : "/select-workspace",
        { replace: true },
      );
    } catch (submitError) {
      if (submitError instanceof ConsoleApiError) {
        setError(
          submitError.status === 401
            ? "Email or password is incorrect."
            : submitError.status >= 500
              ? "The control plane is unavailable. Try again shortly."
              : submitError.message,
        );
      } else {
        setError("Sign-in failed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
      <div className="auth-form-panel">
        <AuthFormHeader
          title="Welcome back"
          description="Sign in to your OSVA workspace."
        />
        <form className="auth-form" onSubmit={(event) => void onSubmit(event)}>
          <TextField
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="you@company.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            showRequiredBadge={false}
          />
          <PasswordField
            label="Password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error !== undefined ? (
            <InlineMessage tone="error">{error}</InlineMessage>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            className="auth-form-submit"
            loading={submitting}
            disabled={submitting}
          >
            Sign in
          </Button>
        </form>
        <AuthSecondaryNav />
      </div>
    </AuthLayout>
  );
}
