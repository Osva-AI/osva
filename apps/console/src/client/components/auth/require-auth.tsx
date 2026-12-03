import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../../context/auth-context";
import { sanitizeReturnPath } from "../../lib/return-path";
import { LoadingBlock } from "../loading/loading-block";
import { AuthCompactBrandLockup, AuthLayout } from "./auth-layout";
import { MembershipsErrorPanel } from "./memberships-error-panel";
import { NoWorkspaceAccessPanel } from "./no-workspace-access-panel";

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.sessionQuery.isLoading) {
    return (
      <AuthLayout compactBrand={<AuthCompactBrandLockup />}>
        <div className="auth-form-panel auth-form-panel-loading">
          <LoadingBlock label="Checking session…" />
        </div>
      </AuthLayout>
    );
  }

  if (auth.sessionQuery.isError || !auth.isAuthenticated) {
    const returnTo = sanitizeReturnPath(
      `${location.pathname}${location.search}`,
    );
    const search =
      returnTo === undefined ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;
    return <Navigate to={`/login${search}`} replace />;
  }

  return <Outlet />;
}

export function RequireWorkspace() {
  const auth = useAuth();
  const location = useLocation();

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
    return <NoWorkspaceAccessPanel />;
  }

  if (auth.selectedWorkspace === undefined) {
    const returnTo = sanitizeReturnPath(
      `${location.pathname}${location.search}`,
    );
    const search =
      returnTo === undefined ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;
    return <Navigate to={`/select-workspace${search}`} replace />;
  }

  return <Outlet />;
}
