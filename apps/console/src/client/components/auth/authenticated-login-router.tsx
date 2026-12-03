import { useEffect } from "react";
import { Navigate } from "react-router-dom";

import { useAuth } from "../../context/auth-context";
import { AuthCompactBrandLockup, AuthLayout } from "./auth-layout";
import { LoadingBlock } from "../loading/loading-block";
import { MembershipsErrorPanel } from "./memberships-error-panel";

export function AuthenticatedLoginRouter(props: {
  readonly returnTo: string | undefined;
}) {
  const auth = useAuth();
  const { returnTo } = props;

  useEffect(() => {
    if (auth.membershipsLoading || auth.membershipsError) {
      return;
    }
    if (auth.workspaces.length === 1 && auth.selectedWorkspace === undefined) {
      auth.selectWorkspace(auth.workspaces[0]!.workspaceId);
    }
  }, [
    auth.membershipsError,
    auth.membershipsLoading,
    auth.selectedWorkspace,
    auth.workspaces,
    auth.selectWorkspace,
  ]);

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

  if (auth.workspaces.length === 0) {
    return <Navigate to="/overview" replace />;
  }

  if (auth.workspaces.length === 1) {
    return <Navigate to={returnTo ?? "/overview"} replace />;
  }

  if (auth.selectedWorkspace !== undefined) {
    return <Navigate to={returnTo ?? "/overview"} replace />;
  }

  const workspaceSearch =
    returnTo === undefined ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;
  return <Navigate to={`/select-workspace${workspaceSearch}`} replace />;
}
