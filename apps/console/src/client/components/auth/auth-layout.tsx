import type { ReactNode } from "react";

import { AuthBrandPanel } from "./auth-brand-panel";
import { AuthThemeControl } from "./auth-theme-control";

export interface AuthLayoutProps {
  readonly children: ReactNode;
  readonly compactBrand?: ReactNode;
}

export function AuthLayout({ children, compactBrand }: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <AuthBrandPanel />
      <div className="auth-content-panel">
        <header className="auth-content-toolbar">
          <AuthThemeControl />
        </header>
        {compactBrand !== undefined ? (
          <div className="auth-compact-brand">{compactBrand}</div>
        ) : null}
        <main className="auth-content-main">{children}</main>
      </div>
    </div>
  );
}

export function AuthCompactBrandLockup() {
  return (
    <div className="auth-compact-lockup" aria-label="OSVA">
      <span className="auth-compact-mark" aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2.3 20.4 7v10L12 21.7 3.6 17V7L12 2.3Z" />
          <path d="M12 2.3V12m0 0 8.4-5M12 12 3.6 7m8.4 5v9.7" />
        </svg>
      </span>
      <span className="auth-compact-wordmark">OSVA</span>
    </div>
  );
}
