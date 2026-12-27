export function homeForRole(role: string): string {
  switch (role) {
    case "project_manager":
      return "/projects";
    case "member":
      return "/tasks";
    case "viewer":
      return "/projects";
    default:
      return "/";
  }
}

export function roleLabel(role: string): string {
  switch (role) {
    case "project_manager":
      return "Project Manager";
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "member":
      return "Member";
    case "viewer":
      return "Viewer";
    default:
      return "Workspace";
  }
}
