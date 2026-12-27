"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type DragEvent, type FormEvent, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../../lib/api";
import { WorkspaceShell } from "./workspace-shell";

const statuses = [
  { value: "backlog", label: "Backlog" },
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "in_review", label: "In review" },
  { value: "done", label: "Done" },
] as const;

type TaskStatus = (typeof statuses)[number]["value"];
type Project = { id: string; organization_id: string; name: string; identifier: string };
type OrganizationRoleMap = Record<string, string>;
type Member = { id: string; email: string; display_name: string };
type Task = {
  id: string;
  organization_id: string;
  project_id: string;
  identifier: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: string;
  assigned_user_id: string | null;
  assignee_name: string | null;
  start_date: string | null;
  due_date: string | null;
  estimated_effort: number | null;
  labels: { id: string; name: string; color: string }[];
};
type Comment = {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
};
type Activity = { id: string; action: string; created_at: string };

export function TaskWorkspace({ initialView }: { initialView: "board" | "list" }) {
  const searchParams = useSearchParams();
  const projectId = searchParams.get("project") ?? "";
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [canManageTasks, setCanManageTasks] = useState(false);
  const [canUpdateAssignedTasks, setCanUpdateAssignedTasks] = useState(false);
  const [canCreateTasks, setCanCreateTasks] = useState(false);
  const [organizationRoles, setOrganizationRoles] = useState<OrganizationRoleMap>({});
  const [loading, setLoading] = useState(Boolean(projectId) || initialView === "list");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [labelFilter, setLabelFilter] = useState("");
  const [taskSearch, setTaskSearch] = useState("");
  const [sortBy, setSortBy] = useState<"updated_at" | "title" | "due_date">("updated_at");
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [editingCommentId, setEditingCommentId] = useState("");
  const [editingCommentBody, setEditingCommentBody] = useState("");

  useEffect(() => {
    const id = projectId;
    if (!id && initialView !== "list") return;

    const load = async () => {
      try {
        if (!id) {
          const [account, taskResult] = await Promise.all([
            apiRequest<{ id: string; organizations: { id: string; role: string }[] }>("/users/me"),
            apiRequest<{ items: Task[] }>("/tasks?assigned_to_me=true&limit=100"),
          ]);
          setCurrentUserId(account.id);
          setOrganizationRoles(Object.fromEntries(
            account.organizations.map((organization) => [organization.id, organization.role]),
          ));
          setTasks(taskResult.items);
          return;
        }
        const [projectResult, taskResult, memberResult, account] = await Promise.all([
          apiRequest<Project>(`/projects/${id}`),
          apiRequest<{ items: Task[] }>(`/projects/${id}/tasks?limit=100`),
          apiRequest<Member[]>(`/projects/${id}/members`),
          apiRequest<{
            id: string;
            organizations: { id: string; role: string }[];
          }>("/users/me"),
        ]);
        setProject(projectResult);
        setTasks(taskResult.items);
        setMembers(memberResult);
        setCurrentUserId(account.id);
        const roles = Object.fromEntries(
          account.organizations.map((organization) => [organization.id, organization.role]),
        );
        setOrganizationRoles(roles);
        const role = account.organizations.find(
          (organization) => organization.id === projectResult.organization_id,
        )?.role;
        setCanManageTasks(["owner", "admin", "project_manager"].includes(role ?? ""));
        setCanUpdateAssignedTasks(role === "member");
        setCanCreateTasks(["owner", "admin", "project_manager", "member"].includes(role ?? ""));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Project tasks could not be loaded.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [initialView, projectId]);

  const visibleTasks = useMemo(() => {
    const result = tasks.filter((task) => {
      const search = taskSearch.trim().toLowerCase();
      if (search && !`${task.identifier} ${task.title}`.toLowerCase().includes(search)) return false;
      if (priorityFilter && task.priority !== priorityFilter) return false;
      if (assigneeFilter && task.assigned_user_id !== assigneeFilter) return false;
      if (labelFilter && !task.labels.some((label) => label.name.toLowerCase().includes(labelFilter.toLowerCase()))) return false;
      return true;
    });
    if (sortBy === "title") return result.sort((left, right) => left.title.localeCompare(right.title));
    if (sortBy === "due_date") return result.sort((left, right) => (left.due_date ?? "9999").localeCompare(right.due_date ?? "9999"));
    return result;
  }, [tasks, priorityFilter, assigneeFilter, labelFilter, sortBy, taskSearch]);

  function canManageTask(task: Task): boolean {
    if (projectId) return canManageTasks;
    return ["owner", "admin", "project_manager"].includes(
      organizationRoles[task.organization_id] ?? "",
    );
  }

  function canUpdateTaskStatus(task: Task): boolean {
    if (canManageTask(task)) return true;
    const role = projectId
      ? (canUpdateAssignedTasks ? "member" : "")
      : organizationRoles[task.organization_id];
    return role === "member" && task.assigned_user_id === currentUserId;
  }

  function canCommentOnTask(task: Task): boolean {
    if (projectId) return canCreateTasks;
    const role = organizationRoles[task.organization_id];
    return Boolean(role) && role !== "viewer";
  }

  async function moveTask(taskId: string, nextStatus: TaskStatus) {
    const previous = tasks;
    setError("");
    setTasks((current) =>
      current.map((task) => task.id === taskId ? { ...task, status: nextStatus } : task),
    );
    try {
      const updated = await apiRequest<Task>(`/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      setTasks((current) => current.map((task) => task.id === taskId ? updated : task));
      if (selectedTask?.id === taskId) setSelectedTask(updated);
    } catch (caught) {
      setTasks(previous);
      setError(caught instanceof Error ? caught.message : "Task status could not be updated.");
    }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    const selectedAssignee = String(form.get("assigned_user_id") ?? "");
    try {
      const task = await apiRequest<Task>(`/projects/${projectId}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          priority: String(form.get("priority") ?? "medium"),
          assigned_user_id: selectedAssignee || null,
          due_date: String(form.get("due_date") ?? "") || null,
          labels: String(form.get("labels") ?? "")
            .split(",")
            .map((label) => label.trim())
            .filter(Boolean),
        }),
      });
      setTasks((current) => [task, ...current]);
      setTitle("");
      formElement.reset();
      setNotice(`${task.identifier} was created.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The task could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function saveTask(event: FormEvent<HTMLFormElement>, task: Task) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest<Task>(`/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: String(form.get("title") ?? ""),
          description: String(form.get("description") ?? ""),
          status: String(form.get("status") ?? task.status),
          priority: String(form.get("priority") ?? task.priority),
          assigned_user_id: String(form.get("assigned_user_id") ?? "") || null,
          start_date: String(form.get("start_date") ?? "") || null,
          due_date: String(form.get("due_date") ?? "") || null,
          estimated_effort: String(form.get("estimated_effort") ?? "") || null,
          labels: String(form.get("labels") ?? "")
            .split(",")
            .map((label) => label.trim())
            .filter(Boolean),
        }),
      });
      setTasks((current) => current.map((item) => item.id === task.id ? updated : item));
      setSelectedTask(updated);
      setNotice(`${updated.identifier} was updated.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Task could not be updated.");
    }
  }

  async function openTask(task: Task) {
    setSelectedTask(task);
    setComments([]);
    setActivities([]);
    setError("");
    try {
      const [commentResult, activityResult, projectMemberList] = await Promise.all([
        apiRequest<Comment[]>(`/tasks/${task.id}/comments`),
        apiRequest<Activity[]>(`/tasks/${task.id}/activity`),
        projectId
          ? Promise.resolve(members)
          : apiRequest<Member[]>(`/projects/${task.project_id}/members`),
      ]);
      setComments(commentResult);
      setActivities(activityResult);
      if (!projectId) setMembers(projectMemberList);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Task details could not be loaded.");
    }
  }

  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTask) return;
    try {
      const comment = await apiRequest<Comment>(`/tasks/${selectedTask.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: commentBody }),
      });
      setComments((current) => [...current, comment]);
      setCommentBody("");
      setNotice("Comment added.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Comment could not be added.");
    }
  }

  async function saveComment(commentId: string) {
    try {
      const updated = await apiRequest<Comment>(`/comments/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: editingCommentBody }),
      });
      setComments((current) => current.map((comment) => comment.id === commentId ? updated : comment));
      setEditingCommentId("");
      setNotice("Comment updated.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Comment could not be updated.");
    }
  }

  async function deleteComment(commentId: string) {
    if (!window.confirm("Delete this comment? This cannot be undone.")) return;
    try {
      await apiRequest<void>(`/comments/${commentId}`, { method: "DELETE" });
      setComments((current) => current.filter((comment) => comment.id !== commentId));
      setNotice("Comment deleted.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Comment could not be deleted.");
    }
  }

  async function deleteTask(task: Task) {
    if (!window.confirm(`Delete ${task.identifier}? This cannot be undone.`)) return;
    try {
      await apiRequest<void>(`/tasks/${task.id}`, { method: "DELETE" });
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setSelectedTask(null);
      setNotice(`${task.identifier} was deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Task could not be deleted.");
    }
  }

  function allowDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }

  function taskCard(task: Task) {
    return (
      <article
        className="task-card"
        draggable={canUpdateTaskStatus(task)}
        key={task.id}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/taskflow-task", task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
      >
        <div className="task-card-meta">
          <span className="task-key">{task.identifier}</span>
          <span className={`priority-pill priority-${task.priority}`}>{task.priority}</span>
        </div>
        <button className="task-title-button" onClick={() => void openTask(task)} type="button">
          {task.title}
        </button>
        {task.labels.length > 0 && (
          <div className="task-labels">
            {task.labels.map((label) => (
              <span className="task-label" key={label.id}>
                <span style={{ backgroundColor: label.color }} />{label.name}
              </span>
            ))}
          </div>
        )}
        <div className="task-card-footer">
          <span>{task.assignee_name ?? "Unassigned"}</span>
          {task.due_date && <time dateTime={task.due_date}>{task.due_date}</time>}
        </div>
        <label className="sr-only" htmlFor={`move-${task.id}`}>Move {task.identifier} to status</label>
        <select
          className="task-status-select"
          disabled={!canUpdateTaskStatus(task)}
          id={`move-${task.id}`}
          onChange={(event) => void moveTask(task.id, event.target.value as TaskStatus)}
          value={task.status}
        >
          {statuses.map((status) => (
            <option key={status.value} value={status.value}>{status.label}</option>
          ))}
        </select>
      </article>
    );
  }

  return (
    <WorkspaceShell active={initialView === "board" ? "Projects" : "My tasks"}>
      <main className="page-content task-workspace" id="main-content">
        <div className="page-heading">
          <div>
            <span className="setup-kicker">{project?.identifier ?? "Project work"}</span>
            <h1>{project?.name ?? (initialView === "board" ? "Kanban board" : "My tasks")}</h1>
            <p>Plan the next step and keep work moving forward.</p>
          </div>
          <div className="view-switch">
            {projectId && (
              <>
                <Link className={initialView === "board" ? "view-switch-active" : ""} href={`/board?project=${projectId}`}>
                  Board
                </Link>
                <Link className={initialView === "list" ? "view-switch-active" : ""} href={`/tasks?project=${projectId}`}>
                  List
                </Link>
              </>
            )}
            <Link className="text-link" href="/projects">All projects</Link>
          </div>
        </div>

        {project && canCreateTasks && (
          <form className="inline-create-form task-create-form" onSubmit={createTask}>
            <div className="form-field task-title-field">
              <label htmlFor="task-title">Task title</label>
              <input
                id="task-title"
                maxLength={200}
                minLength={2}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="What needs to get done?"
                required
                value={title}
              />
            </div>
            <div className="form-field">
              <label htmlFor="task-priority">Priority</label>
              <select defaultValue="medium" id="task-priority" name="priority">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="task-assignee">Assignee</label>
              <select defaultValue="" id="task-assignee" name="assigned_user_id">
                <option value="">Unassigned</option>
                {members
                  .filter((member) => canManageTasks || member.id === currentUserId)
                  .map((member) => (
                    <option key={member.id} value={member.id}>{member.display_name}</option>
                  ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="task-due-date">Due date</label>
              <input id="task-due-date" name="due_date" type="date" />
            </div>
            <div className="form-field">
              <label htmlFor="task-labels">Labels <span>(comma-separated)</span></label>
              <input id="task-labels" name="labels" placeholder="frontend, release" />
            </div>
            <button className="primary-action" disabled={busy} type="submit">
              {busy ? "Adding…" : "Add task"}
            </button>
          </form>
        )}

        <div className="task-toolbar">
          <label className="filter-select">
            <span className="sr-only">Filter tasks by priority</span>
            <select onChange={(event) => setPriorityFilter(event.target.value)} value={priorityFilter}>
              <option value="">All priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
          <label className="filter-select">
            <span className="sr-only">Filter tasks by assignee</span>
            <select onChange={(event) => setAssigneeFilter(event.target.value)} value={assigneeFilter}>
              <option value="">All assignees</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>{member.display_name}</option>
              ))}
            </select>
          </label>
          <label className="search-field">
            <span className="sr-only">Search tasks by title or identifier</span>
            <input
              onChange={(event) => setTaskSearch(event.target.value)}
              placeholder="Search tasks"
              type="search"
              value={taskSearch}
            />
          </label>
          <label className="search-field">
            <span className="sr-only">Filter tasks by label</span>
            <input
              onChange={(event) => setLabelFilter(event.target.value)}
              placeholder="Filter labels"
              value={labelFilter}
            />
          </label>
          {initialView === "list" && (
            <label className="filter-select">
              <span className="sr-only">Sort tasks</span>
              <select onChange={(event) => setSortBy(event.target.value as typeof sortBy)} value={sortBy}>
                <option value="updated_at">Recently updated</option>
                <option value="title">Title</option>
                <option value="due_date">Due date</option>
              </select>
            </label>
          )}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        {loading ? (
          <div className="loading-state" role="status">Loading project tasks…</div>
        ) : !projectId && initialView === "board" ? (
          <div className="empty-state">
            <h2>Choose a project to get started</h2>
            <p>Open a project to see its board and task list.</p>
            <Link className="primary-action" href="/projects">Browse projects</Link>
          </div>
        ) : projectId && !project ? (
          <div className="empty-state">
            <h2>Project unavailable</h2>
            <p>{error || "You may not have access to this project."}</p>
          </div>
        ) : initialView === "board" ? (
          <section className="kanban-board" aria-label="Task board">
            {statuses.map((status) => {
              const columnTasks = visibleTasks.filter((task) => task.status === status.value);
              return (
                <section
                  aria-label={`${status.label}, ${columnTasks.length} tasks`}
                  className={`kanban-column kanban-${status.value}`}
                  key={status.value}
                  onDragOver={allowDrop}
                  onDrop={(event) => {
                    event.preventDefault();
                    const taskId = event.dataTransfer.getData("text/taskflow-task");
                    if (taskId) void moveTask(taskId, status.value);
                  }}
                >
                  <header className="kanban-column-heading">
                    <span className="column-status-mark" />
                    <h2>{status.label}</h2>
                    <span className="column-count">{columnTasks.length}</span>
                  </header>
                  <div className="kanban-cards">
                    {columnTasks.map(taskCard)}
                    {columnTasks.length === 0 && <p className="column-empty">Drop tasks here</p>}
                  </div>
                </section>
              );
            })}
          </section>
        ) : (
          <div className="task-list-table-wrap">
            <table className="task-list-table">
              <thead>
                <tr><th>Task</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due date</th></tr>
              </thead>
              <tbody>
                {visibleTasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <button className="task-title-button" onClick={() => void openTask(task)} type="button">
                        <span className="task-key">{task.identifier}</span>{task.title}
                      </button>
                    </td>
                    <td>{task.assignee_name ?? "Unassigned"}</td>
                    <td>
                      <label className="sr-only" htmlFor={`list-move-${task.id}`}>Change status of {task.identifier}</label>
                      <select
                        className="table-select"
                        disabled={!canUpdateTaskStatus(task)}
                        id={`list-move-${task.id}`}
                        onChange={(event) => void moveTask(task.id, event.target.value as TaskStatus)}
                        value={task.status}
                      >
                        {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                      </select>
                    </td>
                    <td><span className={`priority-pill priority-${task.priority}`}>{task.priority}</span></td>
                    <td>{task.due_date ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visibleTasks.length === 0 && <p className="empty-inline">No tasks match these filters.</p>}
          </div>
        )}

        {selectedTask && (
          <section className="task-detail-panel" aria-labelledby="task-detail-title">
            <div className="task-detail-heading">
              <div>
                <span className="task-key">{selectedTask.identifier}</span>
                <h2 id="task-detail-title">{selectedTask.title}</h2>
              </div>
              <button className="quiet-button" onClick={() => setSelectedTask(null)} type="button">Close details</button>
            </div>
            <p className="task-detail-description">{selectedTask.description || "No description added."}</p>
            <div className="task-detail-controls">
              {canManageTask(selectedTask) ? (
                <span>Status: <strong>{selectedTask.status.replace("_", " ")}</strong></span>
              ) : (
                <label>
                  Status
                  <select
                    disabled={!canUpdateTaskStatus(selectedTask)}
                    onChange={(event) => void moveTask(selectedTask.id, event.target.value as TaskStatus)}
                    value={selectedTask.status}
                  >
                    {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </select>
                </label>
              )}
              <span>Priority: <strong>{selectedTask.priority}</strong></span>
              <span>Assignee: <strong>{selectedTask.assignee_name ?? "Unassigned"}</strong></span>
              {selectedTask.due_date && <span>Due: <strong>{selectedTask.due_date}</strong></span>}
              {canManageTask(selectedTask) && (
                <button className="danger-button" onClick={() => void deleteTask(selectedTask)} type="button">
                  Delete task
                </button>
              )}
            </div>
            {canManageTask(selectedTask) && (
              <form
                className="task-edit-form"
                key={selectedTask.id}
                onSubmit={(event) => void saveTask(event, selectedTask)}
              >
                <label className="form-field" htmlFor="edit-task-title">
                  <span>Title</span>
                  <input
                    defaultValue={selectedTask.title}
                    id="edit-task-title"
                    maxLength={200}
                    minLength={2}
                    name="title"
                    required
                  />
                </label>
                <label className="form-field task-edit-description" htmlFor="edit-task-description">
                  <span>Description</span>
                  <textarea
                    defaultValue={selectedTask.description}
                    id="edit-task-description"
                    maxLength={10000}
                    name="description"
                    rows={3}
                  />
                </label>
                <label className="form-field" htmlFor="edit-task-status">
                  <span>Status</span>
                  <select defaultValue={selectedTask.status} id="edit-task-status" name="status">
                    {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </select>
                </label>
                <label className="form-field" htmlFor="edit-task-priority">
                  <span>Priority</span>
                  <select defaultValue={selectedTask.priority} id="edit-task-priority" name="priority">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
                <label className="form-field" htmlFor="edit-task-assignee">
                  <span>Assignee</span>
                  <select defaultValue={selectedTask.assigned_user_id ?? ""} id="edit-task-assignee" name="assigned_user_id">
                    <option value="">Unassigned</option>
                    {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
                  </select>
                </label>
                <label className="form-field" htmlFor="edit-task-start">
                  <span>Start date</span>
                  <input defaultValue={selectedTask.start_date ?? ""} id="edit-task-start" name="start_date" type="date" />
                </label>
                <label className="form-field" htmlFor="edit-task-due">
                  <span>Due date</span>
                  <input defaultValue={selectedTask.due_date ?? ""} id="edit-task-due" name="due_date" type="date" />
                </label>
                <label className="form-field" htmlFor="edit-task-effort">
                  <span>Estimated effort</span>
                  <input
                    defaultValue={selectedTask.estimated_effort ?? ""}
                    id="edit-task-effort"
                    min="0"
                    name="estimated_effort"
                    step="0.25"
                    type="number"
                  />
                </label>
                <label className="form-field" htmlFor="edit-task-labels">
                  <span>Labels <small>(comma-separated)</small></span>
                  <input
                    defaultValue={selectedTask.labels.map((label) => label.name).join(", ")}
                    id="edit-task-labels"
                    name="labels"
                  />
                </label>
                <button className="primary-action" type="submit">Save task</button>
              </form>
            )}
            <div className="task-detail-columns">
              <section aria-labelledby="comments-title">
                <h3 id="comments-title">Comments</h3>
                {comments.map((comment) => (
                  <article className="comment-item" key={comment.id}>
                    <div className="comment-heading">
                      <strong>{comment.author_name}</strong>
                      <time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString()}</time>
                    </div>
                    {editingCommentId === comment.id ? (
                      <div className="comment-edit">
                        <label className="sr-only" htmlFor={`edit-comment-${comment.id}`}>Edit comment</label>
                        <textarea
                          id={`edit-comment-${comment.id}`}
                          maxLength={10000}
                          onChange={(event) => setEditingCommentBody(event.target.value)}
                          value={editingCommentBody}
                        />
                        <button className="text-link" onClick={() => void saveComment(comment.id)} type="button">Save</button>
                        <button className="quiet-button" onClick={() => setEditingCommentId("")} type="button">Cancel</button>
                      </div>
                    ) : (
                      <>
                        <p>{comment.body}</p>
                        {comment.author_id === currentUserId && (
                          <div className="comment-actions">
                            <button
                              className="text-link"
                              onClick={() => {
                                setEditingCommentId(comment.id);
                                setEditingCommentBody(comment.body);
                              }}
                              type="button"
                            >
                              Edit
                            </button>
                            <button className="text-link danger-text" onClick={() => void deleteComment(comment.id)} type="button">
                              Delete
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </article>
                ))}
                {comments.length === 0 && <p className="empty-inline">No comments yet.</p>}
                {canCommentOnTask(selectedTask) && (
                  <form className="comment-form" onSubmit={addComment}>
                    <label htmlFor="comment-body">Add a comment</label>
                    <textarea
                      id="comment-body"
                      maxLength={10000}
                      onChange={(event) => setCommentBody(event.target.value)}
                      required
                      value={commentBody}
                    />
                    <button className="primary-action" type="submit">Post comment</button>
                  </form>
                )}
              </section>
              <section aria-labelledby="activity-title">
                <h3 id="activity-title">Activity</h3>
                {activities.map((activity) => (
                  <div className="activity-item" key={activity.id}>
                    <span className="activity-marker" />
                    <div><strong>{activity.action.replace(".", " ")}</strong><time dateTime={activity.created_at}>{new Date(activity.created_at).toLocaleString()}</time></div>
                  </div>
                ))}
                {activities.length === 0 && <p className="empty-inline">No activity yet.</p>}
              </section>
            </div>
          </section>
        )}
      </main>
    </WorkspaceShell>
  );
}
