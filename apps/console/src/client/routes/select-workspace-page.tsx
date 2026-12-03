import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  AuthCompactBrandLockup,
  AuthLayout,
} from "../components/auth/auth-layout";
import { AuthFormHeader } from "../components/auth/auth-form-header";
import { MembershipsErrorPanel } from "../components/auth/memberships-error-panel";
import { WorkspaceSelectCard } from "../components/auth/workspace-select-card";
import { LoadingBlock } from "../components/loading/loading-block";
import { Button } from "../components/ui/button";
import { useAuth } from "../context/auth-context";
import { sanitizeReturnPath } from "../lib/return-path";

export function SelectWorkspacePage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [signingOut, setSigningOut] = useState(false);
  const returnTo =
    sanitizeReturnPath(searchParams.get("returnTo")) ?? "/overview";

  if (auth.membershipsLoading) {
    return (
      <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
        <div className="auth-form-panel auth-form-panel-loading">
          <LoadingBlock label="Loading workspaces…" />
        </div>
      </AuthLayout>
    );
  }

  if (auth.membershipsError) {
    return <MembershipsErrorPanel onRetry={() => auth.refetchWorkspaces()} />;
  }

  async function onSignOut(): Promise<void> {
    setSigningOut(true);
    try {
      await auth.logout();
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
      <div className="auth-form-panel auth-form-panel-wide">
        <AuthFormHeader
          title="Select a workspace"
          description="Choose a workspace to continue. You can switch workspaces later."
        />
        <ul className="workspace-select-list">
          {auth.workspaces.map((workspace) => (
            <WorkspaceSelectCard
              key={workspace.workspaceId}
              workspace={workspace}
              onSelect={() => {
                auth.selectWorkspace(workspace.workspaceId);
                navigate(returnTo, { replace: true });
              }}
            />
          ))}
        </ul>
        <WorkspaceSignOutFooter
          signingOut={signingOut}
          onSignOut={() => void onSignOut()}
        />
      </div>
    </AuthLayout>
  );
}

function WorkspaceSignOutFooter(props: {
  readonly signingOut: boolean;
  readonly onSignOut: () => void;
}) {
  return (
    <div className="auth-form-actions auth-form-actions-split">
      <Button
        type="button"
        variant="secondary"
        loading={props.signingOut}
        onClick={props.onSignOut}
      >
        Sign out
      </Button>
    </div>
  );
}
