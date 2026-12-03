import { Link } from "react-router-dom";

export function AuthSecondaryNav() {
  return (
    <div className="auth-secondary-nav" aria-label="Account setup and recovery">
      <p className="auth-secondary-nav-lead">New to this OSVA instance?</p>
      <div className="auth-secondary-nav-actions">
        <Link to="/setup">Activate your account</Link>
        <Link to="/recovery">Reset password</Link>
      </div>
    </div>
  );
}
