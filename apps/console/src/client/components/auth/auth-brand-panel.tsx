import { NavIconBrand } from "../app-shell/nav-icons";

export function AuthBrandPanel() {
  return (
    <aside className="auth-brand-panel" aria-label="OSVA">
      <div className="auth-brand-panel-inner">
        <div className="auth-brand-lockup">
          <span className="auth-brand-mark" aria-hidden="true">
            <NavIconBrand className="auth-brand-icon" />
          </span>
          <p className="auth-brand-wordmark">OSVA</p>
        </div>
        <h1 className="auth-brand-headline">
          The operating system for AI agents.
        </h1>
        <p className="auth-brand-lead">
          Build, orchestrate, and operate AI agents with confidence.
        </p>
        <OsvaCapabilityIllustration />
      </div>
    </aside>
  );
}

function OsvaCapabilityIllustration() {
  return (
    <div className="auth-brand-visual" aria-hidden="true">
      <svg
        className="auth-brand-visual-svg"
        viewBox="0 0 400 248"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="auth-grid"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="0.75" className="auth-visual-grid-dot" />
          </pattern>
        </defs>
        <rect
          x="1"
          y="1"
          width="398"
          height="246"
          rx="16"
          className="auth-visual-frame"
        />
        <rect
          x="12"
          y="12"
          width="376"
          height="224"
          rx="12"
          fill="url(#auth-grid)"
          className="auth-visual-grid-fill"
        />
        <rect
          x="142"
          y="28"
          width="116"
          height="40"
          rx="10"
          className="auth-visual-card auth-visual-card-workflow"
        />
        <path
          d="M156 44h88M156 52h60"
          className="auth-visual-card-line"
          strokeWidth="2"
        />
        <text x="154" y="40" className="auth-visual-label">
          Workflow
        </text>
        <rect
          x="56"
          y="108"
          width="104"
          height="52"
          rx="10"
          className="auth-visual-card auth-visual-card-agent"
        />
        <circle cx="78" cy="134" r="10" className="auth-visual-agent-icon" />
        <path
          d="M74 134h8M78 130v8"
          className="auth-visual-agent-glyph"
          strokeWidth="1.5"
        />
        <text x="94" y="128" className="auth-visual-label">
          Agent A
        </text>
        <text x="94" y="144" className="auth-visual-sublabel">
          Execute
        </text>
        <rect
          x="240"
          y="108"
          width="104"
          height="52"
          rx="10"
          className="auth-visual-card auth-visual-card-agent"
        />
        <circle cx="262" cy="134" r="10" className="auth-visual-agent-icon" />
        <path
          d="M258 134h8M262 130v8"
          className="auth-visual-agent-glyph"
          strokeWidth="1.5"
        />
        <text x="278" y="128" className="auth-visual-label">
          Agent B
        </text>
        <text x="278" y="144" className="auth-visual-sublabel">
          Tool call
        </text>
        <path
          d="M200 68v28M108 134h32M292 134h-32"
          className="auth-visual-edge"
        />
        <rect
          x="124"
          y="184"
          width="152"
          height="44"
          rx="10"
          className="auth-visual-card auth-visual-card-governance"
        />
        <path
          d="M142 202h24v12h-24zM174 206h16M174 214h28"
          className="auth-visual-governance-glyphs"
          strokeWidth="1.5"
        />
        <text x="142" y="196" className="auth-visual-label">
          Human approval
        </text>
        <path d="M148 160v24M252 160v24" className="auth-visual-edge" />
      </svg>
      <p className="auth-brand-visual-caption">
        Illustrative orchestration — not live activity.
      </p>
    </div>
  );
}
