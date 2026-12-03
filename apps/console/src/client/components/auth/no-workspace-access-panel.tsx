import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../../context/auth-context";
import { AuthCompactBrandLockup, AuthLayout } from "./auth-layout";
import { AuthFormHeader } from "./auth-form-header";
import { Button } from "../ui/button";
import { InlineMessage } from "../ui/inline-message";

export function NoWorkspaceAccessPanel() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onSignOut(): Promise<void> {
    setSigningOut(true);
    setError(undefined);
    try {
      await auth.logout();
      navigate("/login", { replace: true });
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
      <div className="auth-form-panel">
        <AuthFormHeader
          title="No workspace access"
          description="Your account is active, but it is not a member of any workspace yet. Ask a workspace owner or operator to provision membership before using the Console."
        />
        <InlineMessage tone="info" title="What to do next">
          Contact an organization operator with access to workspace membership
          administration. They can invite you with a one-time setup token when
          needed.
        </InlineMessage>
        {error !== undefined ? (
          <InlineMessage tone="error">{error}</InlineMessage>
        ) : null}
        <div className="auth-form-actions auth-form-actions-split">
          <Button
            type="button"
            variant="primary"
            loading={signingOut}
            onClick={() => void onSignOut()}
          >
            Sign out
          </Button>
          <Link to="/login" className="auth-text-link">
            Return to sign in
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
