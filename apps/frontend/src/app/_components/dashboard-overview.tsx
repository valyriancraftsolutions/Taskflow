"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { apiRequest } from "../../lib/api";

type Dashboard = {
  total_projects: number;
  active_projects: number;
  completed_projects: number;
  total_tasks: number;
  assigned_to_me: number;
  pending_tasks: number;
  overdue_tasks: number;
  completed_tasks: number;
  unread_notifications: number;
  task_status_distribution: Record<string, number>;
  project_progress: {
    id: string;
    name: string;
    identifier: string;
    progress: number;
    status: string;
    total_tasks: number;
    due_date: string | null;
  }[];
  upcoming_deadlines: {
    id: string;
    identifier: string;
    title: string;
    project_id: string;
    due_date: string;
  }[];
  recent_activity: {
    id: string;
    action: string;
    entity_type: string;
    entity_id: string;
    created_at: string;
  }[];
};

const metricCards = [
  { key: "total_projects", label: "Projects", note: "Across your workspaces" },
  { key: "active_projects", label: "Active projects", note: "Moving forward" },
  { key: "total_tasks", label: "Total tasks", note: "Across accessible projects" },
  { key: "assigned_to_me", label: "Assigned to me", note: "Your next priorities" },
  { key: "overdue_tasks", label: "Overdue", note: "Needs attention" },
  { key: "completed_tasks", label: "Tasks completed", note: "Work delivered" },
] as const;

const statusNames: Record<string, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  in_review: "In review",
  done: "Done",
};

export function DashboardOverview() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<Dashboard>("/dashboard/summary")
      .then(setData)
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : "Dashboard data could not be loaded.");
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="loading-state" role="status">Loading your workspace overview…</div>;
  }
  if (error) {
    return (
      <div className="dashboard-unavailable" role="status">
        <p>{error}</p>
        <span>Sign in and join an organization to see live project and task data.</span>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div className="dashboard-data">
      <section className="metric-grid" aria-label="Workspace overview">
        {metricCards.map((metric, index) => (
          <article className="metric-card" key={metric.key}>
            <span className="metric-label">{metric.label}</span>
            <strong className="metric-value">{data[metric.key]}</strong>
            <span className="metric-note">{metric.note}</span>
            <span className={`metric-decoration metric-decoration-${index + 1}`} aria-hidden="true" />
          </article>
        ))}
      </section>

      <div className="dashboard-panels">
        <section className="data-panel" aria-labelledby="project-progress-title">
          <div className="panel-heading">
            <div>
              <span className="setup-kicker">At a glance</span>
              <h2 id="project-progress-title">Project progress</h2>
            </div>
            <Link className="text-link" href="/projects">View projects <span aria-hidden="true">→</span></Link>
          </div>
          {data.project_progress.length === 0 ? (
            <p className="empty-inline">Projects you can access will appear here.</p>
          ) : (
            <div className="progress-list">
              {data.project_progress.map((project) => (
                <Link className="progress-project" href={`/board?project=${project.id}`} key={project.id}>
                  <span className="progress-project-key">{project.identifier}</span>
                  <span className="progress-project-main">
                    <span className="progress-project-title">{project.name}</span>
                    <span className="progress-track"><span style={{ width: `${project.progress}%` }} /></span>
                  </span>
                  <span className="progress-project-percent">{project.progress}%</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="data-panel status-panel" aria-labelledby="task-status-title">
          <div className="panel-heading">
            <div>
              <span className="setup-kicker">Task distribution</span>
              <h2 id="task-status-title">Status breakdown</h2>
            </div>
          </div>
          <div className="status-bars" role="img" aria-label="Tasks grouped by status">
            {Object.entries(data.task_status_distribution).map(([status, count]) => {
              const percentage = data.total_tasks
                ? Math.round((count / data.total_tasks) * 100)
                : 0;
              return (
                <div className="status-bar-row" key={status}>
                  <span>{statusNames[status] ?? status}</span>
                  <span className="status-bar-track">
                    <span className={`status-bar-fill status-fill-${status}`} style={{ width: `${percentage}%` }} />
                  </span>
                  <strong>{count}</strong>
                </div>
              );
            })}
          </div>
        </section>

        <section className="data-panel" aria-labelledby="deadline-title">
          <div className="panel-heading">
            <div>
              <span className="setup-kicker">Coming up</span>
              <h2 id="deadline-title">Upcoming deadlines</h2>
            </div>
            <Link className="text-link" href="/tasks">My tasks <span aria-hidden="true">→</span></Link>
          </div>
          {data.upcoming_deadlines.length === 0 ? (
            <p className="empty-inline">No deadlines in the next seven days.</p>
          ) : (
            <div className="deadline-list">
              {data.upcoming_deadlines.map((task) => (
                <Link className="deadline-item" href={`/board?project=${task.project_id}`} key={task.id}>
                  <span className="deadline-date">{task.due_date}</span>
                  <span><strong>{task.title}</strong><small>{task.identifier}</small></span>
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="data-panel" aria-labelledby="activity-title">
          <div className="panel-heading">
            <div>
              <span className="setup-kicker">Latest updates</span>
              <h2 id="activity-title">Recent activity</h2>
            </div>
          </div>
          {data.recent_activity.length === 0 ? (
            <p className="empty-inline">Project and task updates will appear here.</p>
          ) : (
            <div className="activity-list">
              {data.recent_activity.map((activity) => (
                <div className="activity-item" key={activity.id}>
                  <span className="activity-marker" />
                  <div>
                    <strong>{activity.action.replace(".", " ")}</strong>
                    <time dateTime={activity.created_at}>{new Date(activity.created_at).toLocaleString()}</time>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
