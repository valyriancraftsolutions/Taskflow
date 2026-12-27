"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { WorkspaceShell } from "../_components/workspace-shell";
import { apiRequest } from "../../lib/api";

type Notification = {
  id: string;
  kind: string;
  title: string;
  message: string;
  entity_type: string | null;
  read_at: string | null;
  created_at: string;
};
type NotificationResponse = {
  items: Notification[];
  total: number;
  unread_count: number;
};

export default function NotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    const loadNotifications = async () => {
      try {
        const result = await apiRequest<NotificationResponse>("/notifications?limit=100");
        if (!cancelled) {
          setItems(result.items);
          setUnreadCount(result.unread_count);
          setError("");
        }
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Notifications could not be loaded.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadNotifications();
    return () => { cancelled = true; };
  }, []);

  function publishUnreadCount(count: number) {
    window.dispatchEvent(new CustomEvent("taskflow:notifications-updated", { detail: count }));
  }

  async function markRead(notification: Notification) {
    if (pendingIds.has(notification.id)) return;
    setPendingIds((current) => new Set(current).add(notification.id));
    setError("");
    try {
      await apiRequest(`/notifications/${notification.id}/read`, { method: "PATCH" });
      setItems((current) => current.map((item) =>
        item.id === notification.id ? { ...item, read_at: new Date().toISOString() } : item,
      ));
      setUnreadCount((count) => {
        const nextCount = Math.max(0, count - 1);
        publishUnreadCount(nextCount);
        return nextCount;
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Notification could not be marked as read.");
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(notification.id);
        return next;
      });
    }
  }

  async function markAllRead() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      const now = new Date().toISOString();
      setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at ?? now })));
      setUnreadCount(0);
      publishUnreadCount(0);
      setNotice("All notifications marked as read.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Notifications could not be marked as read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell active="Notifications">
      <main className="page-content" id="main-content">
        <div className="page-heading">
          <div>
            <span className="setup-kicker">Your workspace updates</span>
            <h1>Notifications</h1>
            <p>Stay up to date on assignments, comments, invitations, and deadlines.</p>
          </div>
          {unreadCount > 0 && (
            <button className="quiet-button" disabled={busy} onClick={() => void markAllRead()} type="button">
              Mark all read
            </button>
          )}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}

        {loading ? (
          <div className="loading-state" role="status">Loading notifications…</div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-mark" aria-hidden="true">✓</span>
            <h2>You’re all caught up</h2>
            <p>New task assignments, comments, and deadline reminders will show up here.</p>
          </div>
        ) : (
          <section className="data-panel notification-panel" aria-label="Your notifications">
            <div className="notification-list">
              {items.map((notification) => (
                <article
                  className={`notification-row${notification.read_at ? "" : " notification-unread"}`}
                  key={notification.id}
                >
                  <span className="notification-indicator" aria-hidden="true" />
                  <div className="notification-copy">
                    <div className="notification-title-row">
                      <h2>{notification.title}</h2>
                      <time dateTime={notification.created_at}>
                        {new Date(notification.created_at).toLocaleString()}
                      </time>
                    </div>
                    <p>{notification.message}</p>
                    <span className="notification-kind">{notification.kind.replaceAll("_", " ")}</span>
                  </div>
                  <div className="notification-actions">
                    {notification.entity_type === "task" && (
                      <Link className="text-link" href="/tasks">View tasks</Link>
                    )}
                    {!notification.read_at && (
                      <button
                        className="text-link"
                        disabled={pendingIds.has(notification.id)}
                        onClick={() => void markRead(notification)}
                        type="button"
                      >
                        {pendingIds.has(notification.id) ? "Updating…" : "Mark read"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        {!loading && items.length > 0 && (
          <p className="notification-summary" aria-live="polite">
            {unreadCount} unread · Showing {items.length} recent notifications
          </p>
        )}
      </main>
    </WorkspaceShell>
  );
}
