import { humanWorkspaceRole } from "../../lib/workspace-role-label";
import { workspaceInitials } from "../../lib/workspace-initials";
import type { WorkspaceMembershipSummary } from "../../context/auth-context";

export interface WorkspaceSelectCardProps {
  readonly workspace: WorkspaceMembershipSummary;
  readonly onSelect: () => void;
}

export function WorkspaceSelectCard({
  workspace,
  onSelect,
}: WorkspaceSelectCardProps) {
  const initials = workspaceInitials(workspace.name);
  return (
    <li>
      <button
        type="button"
        className="workspace-select-card"
        onClick={onSelect}
      >
        <span className="workspace-select-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="workspace-select-body">
          <span className="workspace-select-name">{workspace.name}</span>
          <span className="workspace-select-meta">
            <span className="workspace-select-role">
              {humanWorkspaceRole(workspace.role)}
            </span>
            <span className="workspace-select-id mono">
              {workspace.workspaceId}
            </span>
          </span>
        </span>
        <span className="workspace-select-chevron" aria-hidden="true">
          →
        </span>
      </button>
    </li>
  );
}
