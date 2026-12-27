"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { WorkspaceShell } from "../_components/workspace-shell";
import { apiRequest, selectedOrganizationId } from "../../lib/api";

type Organization = { id: string; role: string };
type Project = {
  id: string;
  name: string;
  description: string;
  identifier: string;
  status: string;
  priority: string;
  due_date: string | null;
  start_date: string | null;
  task_count: number;
  completed_task_count: number;
  progress: number;
};
type ProjectMember = { id: string; email: string; display_name: string };
type ProjectActivity = { id: string; action: string; created_at: string };
type UserData = { organizations: Organization[] };
type ProjectList = { items: Project[]; total: number };

export default function ProjectsPage() {
  const [organizationId, setOrganizationId] = useState("");
  const [canCreate, setCanCreate] = useState(false);
  const [actorRole, setActorRole] = useState("");
  const organizationsRef = useRef<Organization[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [name, setName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [toolsProjectId, setToolsProjectId] = useState("");
  const [editingProjectId, setEditingProjectId] = useState("");
  const [projectMembers, setProjectMembers] = useState<ProjectMember[]>([]);
  const [organizationMembers, setOrganizationMembers] = useState<ProjectMember[]>([]);
  const [projectActivity, setProjectActivity] = useState<ProjectActivity[]>([]);
  const [memberToAdd, setMemberToAdd] = useState("");
  const [busyMember, setBusyMember] = useState(false);

  const loadProjects = useCallback(async (orgId: string) => {
    if (!orgId) {
      setProjects([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const query = new URLSearchParams({ search, limit: "100" });
      if (statusFilter) query.set("status", statusFilter);
      const result = await apiRequest<ProjectList>(
        `/organizations/${orgId}/projects?${query.toString()}`,
      );
      setProjects(result.items);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Projects could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const loadOrganization = async () => {
      try {
        const user = await apiRequest<UserData>("/users/me");
        organizationsRef.current = user.organizations;
        setStatusFilter(new URLSearchParams(window.location.search).get("status") ?? "");
        const saved = selectedOrganizationId();
        const selected = user.organizations.find((item) => item.id === saved)
          ?? user.organizations[0];
        if (selected) {
          setOrganizationId(selected.id);
          setActorRole(selected.role);
          setCanCreate(["owner", "admin", "project_manager"].includes(selected.role));
          localStorage.setItem("taskflow:organization", selected.id);
        } else {
          setLoading(false);
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Your workspace could not be loaded.");
        setLoading(false);
      }
    };
    void loadOrganization();
    const changeOrganization = () => {
      const id = selectedOrganizationId();
      const organization = organizationsRef.current.find((item) => item.id === id);
      setOrganizationId(id);
      setActorRole(organization?.role ?? "");
    };
    const changeProjectFilter = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") {
        setStatusFilter(event.detail);
      }
    };
    window.addEventListener("taskflow:organization-changed", changeOrganization);
    window.addEventListener("taskflow:project-filter", changeProjectFilter);
    return () => {
      window.removeEventListener("taskflow:organization-changed", changeOrganization);
      window.removeEventListener("taskflow:project-filter", changeProjectFilter);
    };
  }, []);

  useEffect(() => {
    const refreshProjects = async () => {
      if (organizationId) await loadProjects(organizationId);
    };
    void refreshProjects();
  }, [organizationId, loadProjects]);

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<Project>(`/organizations/${organizationId}/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          identifier: identifier || undefined,
        }),
      });
      setName("");
      setIdentifier("");
      setNotice(`${result.name} was created.`);
      await loadProjects(organizationId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The project could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function openProjectTools(project: Project) {
    if (toolsProjectId === project.id) {
      setToolsProjectId("");
      setEditingProjectId("");
      return;
    }
    setToolsProjectId(project.id);
    setEditingProjectId("");
    setMemberToAdd("");
    setError("");
    try {
      const [members, orgMembers, activity] = await Promise.all([
        apiRequest<ProjectMember[]>(`/projects/${project.id}/members`),
        apiRequest<ProjectMember[]>(`/organizations/${organizationId}/members`),
        apiRequest<ProjectActivity[]>(`/projects/${project.id}/activity?limit=20`),
      ]);
      setProjectMembers(members);
      setOrganizationMembers(orgMembers);
      setProjectActivity(activity);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Project details could not be loaded.");
    }
  }

  async function saveProject(event: FormEvent<HTMLFormElement>, project: Project) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest<Project>(`/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          description: String(form.get("description") ?? ""),
          identifier: String(form.get("identifier") ?? ""),
          status: String(form.get("status") ?? project.status),
          priority: String(form.get("priority") ?? project.priority),
          start_date: String(form.get("start_date") ?? "") || null,
          due_date: String(form.get("due_date") ?? "") || null,
        }),
      });
      setProjects((current) => current.map((item) => item.id === project.id ? updated : item));
      setEditingProjectId("");
      setNotice(`${updated.name} was updated.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Project could not be updated.");
    }
  }

  async function addProjectMember(event: FormEvent<HTMLFormElement>, projectId: string) {
    event.preventDefault();
    if (!memberToAdd) return;
    setBusyMember(true);
    setError("");
    try {
      await apiRequest(`/projects/${projectId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: memberToAdd }),
      });
      setMemberToAdd("");
      setProjectMembers(await apiRequest<ProjectMember[]>(`/projects/${projectId}/members`));
      setNotice("Project member added.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Project member could not be added.");
    } finally {
      setBusyMember(false);
    }
  }

  async function removeProjectMember(projectId: string, member: ProjectMember) {
    if (!window.confirm(`Remove ${member.display_name} from this project?`)) return;
    setError("");
    try {
      await apiRequest<void>(`/projects/${projectId}/members/${member.id}`, { method: "DELETE" });
      setProjectMembers((current) => current.filter((item) => item.id !== member.id));
      setNotice(`${member.display_name} was removed from the project.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Project member could not be removed.");
    }
  }

  async function deleteProject(project: Project) {
    if (!window.confirm(`Delete ${project.name} and all its tasks? This cannot be undone.`)) return;
    setError("");
    try {
      await apiRequest<void>(`/projects/${project.id}`, { method: "DELETE" });
      setProjects((current) => current.filter((item) => item.id !== project.id));
      setToolsProjectId("");
      setNotice(`${project.name} was deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Project could not be deleted.");
    }
  }

  const canManageProjects = ["owner", "admin", "project_manager"].includes(actorRole);
  const canDeleteProjects = ["owner", "admin"].includes(actorRole);

  return (
    <WorkspaceShell active="Projects">
      <main className="page-content" id="main-content">
        <div className="page-heading">
          <div>
            <span className="setup-kicker">Plan and deliver</span>
            <h1>Projects</h1>
            <p>Keep project goals, people, and progress together.</p>
          </div>
          <span className="count-pill">{projects.length} {projects.length === 1 ? "project" : "projects"}</span>
        </div>

        {canCreate && (
          <form className="inline-create-form" onSubmit={createProject}>
            <div className="form-field">
              <label htmlFor="project-name">Project name</label>
              <input
                id="project-name"
                maxLength={160}
                minLength={2}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Website refresh"
                required
                value={name}
              />
            </div>
            <div className="form-field">
              <label htmlFor="project-identifier">Project key <span>(optional)</span></label>
              <input
                id="project-identifier"
                maxLength={12}
                onChange={(event) => setIdentifier(event.target.value.toUpperCase())}
                pattern="[A-Za-z][A-Za-z0-9]{1,11}"
                placeholder="WEB"
                value={identifier}
              />
            </div>
            <button className="primary-action" disabled={busy} type="submit">
              {busy ? "Creating…" : "Create project"}
            </button>
          </form>
        )}

        <div className="project-toolbar">
          <label className="search-field">
            <span className="sr-only">Search projects</span>
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search projects"
              type="search"
              value={search}
            />
          </label>
          <label className="filter-select">
            <span className="sr-only">Filter by status</span>
            <select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
              <option value="">All statuses</option>
              <option value="planning">Planning</option>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}

        {loading ? (
          <div className="loading-state" role="status">Loading projects…</div>
        ) : !organizationId ? (
          <div className="empty-state">
            <h2>Create or join an organization first</h2>
            <p>Project work belongs to an organization so your team data stays private.</p>
            <Link className="primary-action" href="/">Go to dashboard</Link>
          </div>
        ) : projects.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-mark" aria-hidden="true">P</span>
            <h2>{search || statusFilter ? "No matching projects" : "No projects yet"}</h2>
            <p>
              {canCreate
                ? "Create your first project above to give your team a shared place to plan work."
                : "A project manager or organization admin can add projects here."}
            </p>
          </div>
        ) : (
          <section className="project-grid" aria-label="Projects">
            {projects.map((project) => (
              <article className="project-card" key={project.id}>
                <div className="project-card-top">
                  <span className="project-key">{project.identifier}</span>
                  <span className={`status-pill status-${project.status}`}>{project.status.replace("_", " ")}</span>
                </div>
                <h2>{project.name}</h2>
                <p className="project-description">{project.description || "No description added."}</p>
                <div className="project-card-meta">
                  <span>{project.task_count} tasks</span>
                  <span>{project.due_date ? `Due ${project.due_date}` : "No due date"}</span>
                </div>
                <div className="progress-track" aria-label={`${project.progress}% complete`}>
                  <span style={{ width: `${project.progress}%` }} />
                </div>
                <div className="project-card-footer">
                  <span>{project.progress}% complete</span>
                  <Link href={`/board?project=${project.id}`}>Open project <span aria-hidden="true">→</span></Link>
                </div>
                {canManageProjects && (
                  <div className="project-card-actions">
                    <button
                      aria-expanded={toolsProjectId === project.id}
                      className="text-link"
                      onClick={() => void openProjectTools(project)}
                      type="button"
                    >
                      {toolsProjectId === project.id ? "Close project tools" : "Manage project"}
                    </button>
                    {toolsProjectId === project.id && canDeleteProjects && (
                      <button className="text-link danger-text" onClick={() => void deleteProject(project)} type="button">
                        Delete
                      </button>
                    )}
                  </div>
                )}
                {toolsProjectId === project.id && canManageProjects && (
                  <div className="project-tools">
                    {editingProjectId === project.id ? (
                      <form className="project-edit-form" onSubmit={(event) => void saveProject(event, project)}>
                        <label className="form-field" htmlFor={`project-edit-name-${project.id}`}>
                          <span>Name</span>
                          <input defaultValue={project.name} id={`project-edit-name-${project.id}`} maxLength={160} minLength={2} name="name" required />
                        </label>
                        <label className="form-field" htmlFor={`project-edit-key-${project.id}`}>
                          <span>Project key</span>
                          <input defaultValue={project.identifier} id={`project-edit-key-${project.id}`} maxLength={12} minLength={2} name="identifier" pattern="[A-Za-z][A-Za-z0-9]{1,11}" required />
                        </label>
                        <label className="form-field" htmlFor={`project-edit-description-${project.id}`}>
                          <span>Description</span>
                          <textarea defaultValue={project.description} id={`project-edit-description-${project.id}`} maxLength={10000} name="description" rows={3} />
                        </label>
                        <label className="form-field" htmlFor={`project-edit-status-${project.id}`}>
                          <span>Status</span>
                          <select defaultValue={project.status} id={`project-edit-status-${project.id}`} name="status">
                            <option value="planning">Planning</option>
                            <option value="active">Active</option>
                            <option value="on_hold">On hold</option>
                            <option value="completed">Completed</option>
                            <option value="archived">Archived</option>
                          </select>
                        </label>
                        <label className="form-field" htmlFor={`project-edit-priority-${project.id}`}>
                          <span>Priority</span>
                          <select defaultValue={project.priority} id={`project-edit-priority-${project.id}`} name="priority">
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                            <option value="urgent">Urgent</option>
                          </select>
                        </label>
                        <label className="form-field" htmlFor={`project-edit-start-${project.id}`}>
                          <span>Start date</span>
                          <input defaultValue={project.start_date ?? ""} id={`project-edit-start-${project.id}`} name="start_date" type="date" />
                        </label>
                        <label className="form-field" htmlFor={`project-edit-due-${project.id}`}>
                          <span>Due date</span>
                          <input defaultValue={project.due_date ?? ""} id={`project-edit-due-${project.id}`} name="due_date" type="date" />
                        </label>
                        <div className="project-tool-actions">
                          <button className="primary-action" type="submit">Save changes</button>
                          <button className="quiet-button" onClick={() => setEditingProjectId("")} type="button">Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <button className="quiet-button" onClick={() => setEditingProjectId(project.id)} type="button">
                        Edit project details
                      </button>
                    )}
                    <div className="project-tools-section">
                      <h3>Project members</h3>
                      <form className="project-member-form" onSubmit={(event) => void addProjectMember(event, project.id)}>
                        <label className="sr-only" htmlFor={`member-${project.id}`}>Add an organization member to this project</label>
                        <select
                          id={`member-${project.id}`}
                          onChange={(event) => setMemberToAdd(event.target.value)}
                          value={memberToAdd}
                        >
                          <option value="">Select a member</option>
                          {organizationMembers
                            .filter((member) => !projectMembers.some((current) => current.id === member.id))
                            .map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
                        </select>
                        <button className="quiet-button" disabled={!memberToAdd || busyMember} type="submit">Add member</button>
                      </form>
                      <div className="project-member-list">
                        {projectMembers.map((member) => (
                          <div className="project-member-row" key={member.id}>
                            <span>{member.display_name}<small>{member.email}</small></span>
                            <button className="text-link danger-text" onClick={() => void removeProjectMember(project.id, member)} type="button">Remove</button>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="project-tools-section">
                      <h3>Recent activity</h3>
                      {projectActivity.length > 0 ? (
                        <div className="activity-list">
                          {projectActivity.map((activity) => (
                            <div className="activity-item" key={activity.id}>
                              <span className="activity-marker" />
                              <div><strong>{activity.action.replaceAll(".", " ")}</strong><time dateTime={activity.created_at}>{new Date(activity.created_at).toLocaleString()}</time></div>
                            </div>
                          ))}
                        </div>
                      ) : <p className="empty-inline">No project activity yet.</p>}
                    </div>
                  </div>
                )}
              </article>
            ))}
          </section>
        )}
      </main>
    </WorkspaceShell>
  );
}
