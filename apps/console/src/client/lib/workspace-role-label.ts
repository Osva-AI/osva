const ROLE_LABELS: Readonly<Record<string, string>> = {
  ADMIN: "Administrator",
  EDITOR: "Editor",
  DEVELOPER: "Developer",
  OPERATOR: "Operator",
  VIEWER: "Viewer",
};

export function humanWorkspaceRole(role: string): string {
  return ROLE_LABELS[role] ?? role.replaceAll("_", " ");
}
