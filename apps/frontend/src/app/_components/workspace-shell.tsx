"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FormEvent, useEffect, useState } from "react";

import { apiRequest, selectedOrganizationId } from "../../lib/api";
import { roleLabel } from "../../lib/organization-role";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const links = [
  { label: "Dashboard", href: "/", icon: "grid" },
  { label: "My tasks", href: "/tasks", icon: "check" },
  { label: "Projects", href: "/projects", icon: "folder" },
  { label: "Team", href: "/team", icon: "users" },
  { label: "Notifications", href: "/notifications", icon: "bell" },
  { label: "Settings", href: "/settings", icon: "settings" },
] as const;

type Section = (typeof links)[number]["label"];
type Organization = { id: string; name: string; role: string };
type Team = { id: string; name: string; member_count: number; created_at: string };
type Account = { display_name: string; organizations: Organization[] };
type SearchResults = {
  projects: { id: string; name: string; identifier: string; status: string }[];
  tasks: { id: string; title: string; identifier: string; status: string; project_id: string }[];
  members: { id: string; display_name: string; email: string }[];
};

function NavIcon({ name }: { name: string }) {
  const iconPaths: Record<string, ReactNode> = {
    grid: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.25 2.25L16 9" />
      </>
    ),
    folder: <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h5l2 2h8A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />,
    users: (
      <>
        <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" />
        <circle cx="10" cy="8" r="3.5" />
        <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6M20 20v-1.5a2.5 2.5 0 0 0-2.5-2.5" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m19.4 15 .1.1a1.7 1.7 0 1 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 1 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 1 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 1 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 1 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9z" />
      </>
    ),
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    chevron: <path d="m7 10 5 5 5-5" />,
    plus: <path d="M12 5v14M5 12h14" />,
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  );
}

export function WorkspaceShell({
  active,
  children,
}: {
  active: Section;
  children: ReactNode;
}) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [teams, setTeams] = useState<Team[]>([]);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [teamsExpanded, setTeamsExpanded] = useState(true);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [projectFilter, setProjectFilter] = useState("");

  useEffect(() => {
    let disposed = false;
    const loadWorkspace = async () => {
      try {
        const account = await apiRequest<Account>("/users/me");
        if (disposed) return;
        setDisplayName(account.display_name);
        setOrganizations(account.organizations);
        const saved = selectedOrganizationId();
        const selected = account.organizations.find((item) => item.id === saved)?.id
          ?? account.organizations[0]?.id
          ?? "";
        const teamFromRoute = new URLSearchParams(window.location.search).get("team") ?? "";
        const filterFromRoute = new URLSearchParams(window.location.search).get("status") ?? "";
        setOrganizationId(selected);
        setSelectedTeamId(teamFromRoute);
        setProjectFilter(filterFromRoute);
        if (selected) {
          localStorage.setItem("taskflow:organization", selected);
          await loadTeams(selected);
        }
        const notifications = await apiRequest<{ unread_count: number }>(
          "/notifications?limit=1",
        );
        if (!disposed) setUnreadCount(notifications.unread_count);
      } catch (caught) {
        if (!disposed) {
          setWorkspaceError(
            caught instanceof Error ? caught.message : "Workspace navigation could not be loaded.",
          );
        }
      }
    };
    const loadTeams = async (organization: string) => {
      try {
        const result = await apiRequest<Team[]>(`/organizations/${organization}/teams`);
        if (!disposed) {
          setTeams(result);
          setSelectedTeamId((current) =>
            result.some((team) => team.id === current) ? current : "",
          );
        }
      } catch (caught) {
        if (!disposed) {
          setTeams([]);
          setWorkspaceError(
            caught instanceof Error ? caught.message : "Teams could not be loaded.",
          );
        }
      }
    };
    void loadWorkspace();
    const refreshUnreadCount = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "number") {
        setUnreadCount(event.detail);
      }
    };
    const refreshDisplayName = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") {
        setDisplayName(event.detail);
      }
    };
    const refreshTeams = () => {
      const selected = selectedOrganizationId();
      if (selected) void loadTeams(selected);
    };
    const selectTeam = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") {
        setSelectedTeamId(event.detail);
      }
    };
    const changeProjectFilter = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") {
        setProjectFilter(event.detail);
      }
    };
    const closeDrawer = () => setMobileDrawerOpen(false);
    const closeSearch = () => setSearchOpen(false);
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setWorkspaceMenuOpen(false);
        setSearchOpen(false);
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener("taskflow:notifications-updated", refreshUnreadCount);
    window.addEventListener("taskflow:profile-updated", refreshDisplayName);
    window.addEventListener("taskflow:organization-changed", refreshTeams);
    window.addEventListener("taskflow:teams-updated", refreshTeams);
    window.addEventListener("taskflow:team-selected", selectTeam);
    window.addEventListener("taskflow:project-filter", changeProjectFilter);
    window.addEventListener("taskflow:close-drawer", closeDrawer);
    window.addEventListener("taskflow:close-search", closeSearch);
    window.addEventListener("keydown", handleShortcut);
    return () => {
      disposed = true;
      window.removeEventListener("taskflow:notifications-updated", refreshUnreadCount);
      window.removeEventListener("taskflow:profile-updated", refreshDisplayName);
      window.removeEventListener("taskflow:organization-changed", refreshTeams);
      window.removeEventListener("taskflow:teams-updated", refreshTeams);
      window.removeEventListener("taskflow:team-selected", selectTeam);
      window.removeEventListener("taskflow:project-filter", changeProjectFilter);
      window.removeEventListener("taskflow:close-drawer", closeDrawer);
      window.removeEventListener("taskflow:close-search", closeSearch);
      window.removeEventListener("keydown", handleShortcut);
    };
  }, []);

  const selectedOrganization = organizations.find((item) => item.id === organizationId);
  const activeRole = selectedOrganization?.role ?? "";
  const canManageOrganization = ["owner", "admin"].includes(activeRole);
  const canViewTeams = ["owner", "admin", "project_manager"].includes(activeRole);

  function selectOrganization(organization: Organization) {
    setOrganizationId(organization.id);
    setWorkspaceMenuOpen(false);
    setCreateWorkspaceOpen(false);
    setTeams([]);
    setSelectedTeamId("");
    setProjectFilter("");
    setWorkspaceError("");
    localStorage.setItem("taskflow:organization", organization.id);
    window.dispatchEvent(new Event("taskflow:organization-changed"));
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorkspaceBusy(true);
    setWorkspaceError("");
    try {
      const organization = await apiRequest<Organization>("/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWorkspaceName.trim() }),
      });
      setOrganizations((current) => [...current, organization]);
      setNewWorkspaceName("");
      selectOrganization(organization);
      setWorkspaceMenuOpen(false);
    } catch (caught) {
      setWorkspaceError(
        caught instanceof Error ? caught.message : "The workspace could not be created.",
      );
    } finally {
      setWorkspaceBusy(false);
    }
  }

  async function searchWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (query.length < 2) return;
    setSearchBusy(true);
    setSearchError("");
    try {
      setSearchResults(
        await apiRequest<SearchResults>(`/search?q=${encodeURIComponent(query)}&limit=5`),
      );
    } catch (caught) {
      setSearchError(caught instanceof Error ? caught.message : "Search could not be completed.");
    } finally {
      setSearchBusy(false);
    }
  }

  const teamHref = (teamId: string) => `/team?team=${encodeURIComponent(teamId)}`;
  const inviteCreateTeam = () => {
    setMobileDrawerOpen(false);
    window.dispatchEvent(new Event("taskflow:create-team"));
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      {mobileDrawerOpen && (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={() => setMobileDrawerOpen(false)}
          type="button"
        />
      )}
      <aside
        className={`sidebar${mobileDrawerOpen ? " sidebar-open" : ""}`}
        aria-label="Main navigation"
        id="workspace-sidebar"
      >
        <Link className="brand" href="/" aria-label="TaskFlow dashboard">
          <span className="brand-mark">T</span>
          <span className="brand-copy">
            <strong>taskflow</strong>
            <span>by ValyrianCraft</span>
          </span>
        </Link>

        <div className="workspace-picker">
          <button
            aria-controls="workspace-menu"
            aria-expanded={workspaceMenuOpen}
            className="workspace-card workspace-trigger"
            onClick={() => {
              setWorkspaceMenuOpen((open) => !open);
              setCreateWorkspaceOpen(false);
            }}
            type="button"
          >
            <span className="workspace-avatar">
              {selectedOrganization?.name.charAt(0).toUpperCase() ?? "W"}
            </span>
            <span className="workspace-copy">
              <span>{selectedOrganization ? roleLabel(selectedOrganization.role) : "Workspace"}</span>
              <strong>{selectedOrganization?.name ?? "Select a workspace"}</strong>
            </span>
            <span className="workspace-chevron"><NavIcon name="chevron" /></span>
          </button>
          {workspaceMenuOpen && (
            <div aria-label="Workspace options" className="workspace-menu" id="workspace-menu" role="group">
              <span className="workspace-menu-label">Your workspaces</span>
              {organizations.map((organization) => (
                <button
                  aria-current={organization.id === organizationId ? "true" : undefined}
                  className="workspace-option"
                  key={organization.id}
                  onClick={() => selectOrganization(organization)}
                  type="button"
                >
                  <span className="workspace-option-mark">
                    {organization.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="workspace-option-copy">
                    <strong>{organization.name}</strong>
                    <small>{roleLabel(organization.role)}</small>
                  </span>
                  {organization.id === organizationId && <span className="workspace-check">✓</span>}
                </button>
              ))}
              <div className="workspace-menu-divider" />
              {createWorkspaceOpen ? (
                <form className="workspace-create-form" onSubmit={createWorkspace}>
                  <label htmlFor="new-workspace-name">New workspace name</label>
                  <input
                    autoFocus
                    id="new-workspace-name"
                    maxLength={120}
                    minLength={2}
                    onChange={(event) => setNewWorkspaceName(event.target.value)}
                    placeholder="e.g. ValyrianCraft"
                    required
                    value={newWorkspaceName}
                  />
                  <div>
                    <button
                      className="workspace-create-cancel"
                      onClick={() => setCreateWorkspaceOpen(false)}
                      type="button"
                    >
                      Cancel
                    </button>
                    <button className="workspace-create-submit" disabled={workspaceBusy} type="submit">
                      {workspaceBusy ? "Creating…" : "Create"}
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  className="workspace-create-link"
                  onClick={() => setCreateWorkspaceOpen(true)}
                  type="button"
                >
                  <NavIcon name="plus" />
                  Create workspace
                </button>
              )}
            </div>
          )}
        </div>

        <button
          aria-controls="workspace-search-panel"
          aria-expanded={searchOpen}
          aria-label="Search projects, tasks, and teammates"
          className="sidebar-search"
          onClick={() => {
            setSearchOpen((open) => !open);
            setWorkspaceMenuOpen(false);
          }}
          type="button"
        >
          <NavIcon name="search" />
          <span>Search</span>
          <kbd>⌘ K</kbd>
        </button>
        {searchOpen && (
          <div
            aria-label="Workspace search"
            className="workspace-search-panel"
            id="workspace-search-panel"
            role="region"
          >
            <form onSubmit={searchWorkspace}>
              <label className="sr-only" htmlFor="workspace-search">Search projects, tasks, and teammates</label>
              <input
                autoFocus
                id="workspace-search"
                minLength={2}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setSearchResults(null);
                  setSearchError("");
                }}
                placeholder="Search your workspace…"
                value={searchQuery}
              />
              <button disabled={searchBusy || searchQuery.trim().length < 2} type="submit">
                {searchBusy ? "Searching…" : "Search"}
              </button>
            </form>
            {searchError && <p className="workspace-search-error" role="alert">{searchError}</p>}
            {searchResults && (
              <div className="workspace-search-results" aria-live="polite">
                {searchResults.projects.map((project) => (
                  <Link
                    href="/projects"
                    key={`project-${project.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setMobileDrawerOpen(false);
                    }}
                  >
                    <span className="workspace-search-kind">Project</span>
                    <span>{project.name}</span>
                    <small>{project.identifier}</small>
                  </Link>
                ))}
                {searchResults.tasks.map((task) => (
                  <Link
                    href={`/board?project=${encodeURIComponent(task.project_id)}`}
                    key={`task-${task.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setMobileDrawerOpen(false);
                    }}
                  >
                    <span className="workspace-search-kind">Task</span>
                    <span>{task.title}</span>
                    <small>{task.identifier}</small>
                  </Link>
                ))}
                {searchResults.members.map((member) => (
                  <Link
                    href="/team"
                    key={`member-${member.id}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setMobileDrawerOpen(false);
                    }}
                  >
                    <span className="workspace-search-kind">Member</span>
                    <span>{member.display_name}</span>
                    <small>{member.email}</small>
                  </Link>
                ))}
                {searchResults.projects.length + searchResults.tasks.length + searchResults.members.length === 0 && (
                  <p className="workspace-search-empty">No matching projects, tasks, or teammates.</p>
                )}
              </div>
            )}
          </div>
        )}

        <nav className="primary-nav" aria-label="Workspace">
          <span className="nav-caption">Overview</span>
          {links.slice(0, 2).map((item) => (
            <Link
              aria-current={active === item.label ? "page" : undefined}
              className={`nav-item${active === item.label ? " nav-item-active" : ""}`}
              href={item.href}
              key={item.href}
              onClick={() => setMobileDrawerOpen(false)}
            >
              <NavIcon name={item.icon} />
              <span>{item.label === "Dashboard" ? "Home" : item.label}</span>
            </Link>
          ))}

          <span className="nav-caption nav-caption-spaced">Workspace</span>
          <div className="nav-group">
            <button
              aria-expanded={projectsExpanded}
              className={`nav-group-toggle${active === "Projects" ? " nav-item-active" : ""}`}
              onClick={() => setProjectsExpanded((expanded) => !expanded)}
              type="button"
            >
              <NavIcon name="folder" />
              <span>Projects</span>
              <span className={`nav-group-chevron${projectsExpanded ? " is-expanded" : ""}`}>
                <NavIcon name="chevron" />
              </span>
            </button>
            {projectsExpanded && (
              <div className="nav-subitems">
                <Link
                  aria-current={active === "Projects" && !projectFilter ? "page" : undefined}
                  className="nav-subitem"
                  href="/projects"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    window.dispatchEvent(new CustomEvent("taskflow:project-filter", { detail: "" }));
                  }}
                >
                  <span className="nav-subitem-mark">#</span>
                  All projects
                </Link>
                <Link
                  aria-current={active === "Projects" && projectFilter === "active" ? "page" : undefined}
                  className="nav-subitem"
                  href="/projects?status=active"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    window.dispatchEvent(new CustomEvent("taskflow:project-filter", { detail: "active" }));
                  }}
                >
                  <span className="nav-subitem-mark">#</span>
                  Active
                </Link>
                <Link
                  aria-current={active === "Projects" && projectFilter === "archived" ? "page" : undefined}
                  className="nav-subitem"
                  href="/projects?status=archived"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    window.dispatchEvent(new CustomEvent("taskflow:project-filter", { detail: "archived" }));
                  }}
                >
                  <span className="nav-subitem-mark">#</span>
                  Archived
                </Link>
              </div>
            )}
          </div>

          {canViewTeams && <div className="nav-group">
            <div className={`nav-group-heading${active === "Team" ? " nav-group-heading-active" : ""}`}>
              <Link className="nav-group-heading-link" href="/team" onClick={() => setMobileDrawerOpen(false)}>
                <NavIcon name="users" />
                <span>{canManageOrganization ? "Team" : "Teams"}</span>
              </Link>
              <button
                aria-expanded={teamsExpanded}
                aria-label={`${teamsExpanded ? "Collapse" : "Expand"} teams`}
                className="nav-group-chevron-button"
                onClick={() => setTeamsExpanded((expanded) => !expanded)}
                type="button"
              >
                <span className={`nav-group-chevron${teamsExpanded ? " is-expanded" : ""}`}>
                  <NavIcon name="chevron" />
                </span>
              </button>
            </div>
            {teamsExpanded && (
              <div className="nav-subitems team-subitems">
                {teams.map((team) => (
                  <Link
                    aria-label={`${team.name}, ${team.member_count} members`}
                    aria-current={selectedTeamId === team.id ? "page" : undefined}
                    className="nav-subitem"
                    href={teamHref(team.id)}
                    key={team.id}
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      window.dispatchEvent(new CustomEvent("taskflow:team-selected", { detail: team.id }));
                    }}
                  >
                    <span className="nav-subitem-mark">#</span>
                    <span className="nav-subitem-name">{team.name}</span>
                    <small>{team.member_count}</small>
                  </Link>
                ))}
                {selectedOrganization && canManageOrganization && (
                  <Link
                    className="nav-subitem nav-subitem-create"
                    href="/team?create=1"
                    onClick={inviteCreateTeam}
                  >
                    <NavIcon name="plus" />
                    Create team
                  </Link>
                )}
                {canManageOrganization && (
                  <Link
                    aria-current={active === "Team" ? "page" : undefined}
                    className="nav-subitem nav-subitem-manage"
                    href="/team"
                    onClick={() => setMobileDrawerOpen(false)}
                  >
                    Manage people
                  </Link>
                )}
              </div>
            )}
          </div>}

          {links.slice(4).map((item) => (
            <Link
              aria-current={active === item.label ? "page" : undefined}
              className={`nav-item${active === item.label ? " nav-item-active" : ""}`}
              href={item.href}
              key={item.href}
              onClick={() => setMobileDrawerOpen(false)}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
              {item.label === "Notifications" && unreadCount > 0 && (
                <span className="nav-count">{unreadCount > 99 ? "99+" : unreadCount}</span>
              )}
            </Link>
          ))}
        </nav>

        <div className="sidebar-footer">
          <span className="sidebar-user-avatar" aria-hidden="true">
            {displayName.charAt(0).toUpperCase() || "T"}
          </span>
          <span className="sidebar-user-copy">
            <strong>{displayName || "TaskFlow workspace"}</strong>
            <small>{selectedOrganization ? roleLabel(selectedOrganization.role) : "No organization"}</small>
          </span>
          <Link className="sidebar-user-menu" href="/settings" aria-label="Open account settings">
            <span aria-hidden="true">···</span>
          </Link>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button
            aria-controls="workspace-sidebar"
            aria-expanded={mobileDrawerOpen}
            aria-label={mobileDrawerOpen ? "Close navigation" : "Open navigation"}
            className="mobile-menu-toggle"
            onClick={() => setMobileDrawerOpen((open) => !open)}
            type="button"
          >
            <NavIcon name={mobileDrawerOpen ? "close" : "menu"} />
          </button>
          <div className="breadcrumb">
            <span>{selectedOrganization?.name ?? "Workspace"}</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{active === "Dashboard" ? "Home" : active}</strong>
          </div>
          <div className="topbar-actions">
            {displayName && <span className="topbar-user">{displayName}</span>}
            <Link
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
              className="topbar-notifications"
              href="/notifications"
            >
              <NavIcon name="bell" />
              {unreadCount > 0 && <span className="topbar-notification-dot" />}
            </Link>
            <a className="api-link" href={`${apiUrl}/docs`} target="_blank" rel="noreferrer">
              API docs <span aria-hidden="true">↗</span>
            </a>
          </div>
        </header>
        {workspaceError && <p className="shell-error" role="alert">{workspaceError}</p>}
        {children}
      </div>
    </div>
  );
}
