"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { WorkspaceShell } from "../_components/workspace-shell";
import { apiRequest } from "../../lib/api";

type Profile = {
  email: string;
  display_name: string;
  avatar_url: string | null;
};

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const account = await apiRequest<Profile>("/users/me");
        setProfile(account);
        setDisplayName(account.display_name);
        setAvatarUrl(account.avatar_url ?? "");
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Your profile could not be loaded.");
      } finally {
        setLoading(false);
      }
    };
    void loadProfile();
  }, []);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest<Profile>("/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName,
          avatar_url: avatarUrl || null,
        }),
      });
      setProfile(updated);
      setDisplayName(updated.display_name);
      setAvatarUrl(updated.avatar_url ?? "");
      window.dispatchEvent(new CustomEvent("taskflow:profile-updated", {
        detail: updated.display_name,
      }));
      setNotice("Profile updated.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Profile could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setBusy(true);
    try {
      await apiRequest<void>("/auth/password/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      router.replace("/login?message=password-changed");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Password could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  async function logOut() {
    setBusy(true);
    setError("");
    try {
      await apiRequest<void>("/auth/logout", { method: "POST" });
      router.replace("/login");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "You could not be signed out.");
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell active="Settings">
      <main className="page-content" id="main-content">
        <div className="page-heading">
          <div>
            <span className="setup-kicker">Your account</span>
            <h1>Settings</h1>
            <p>Manage your profile and account security.</p>
          </div>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        {loading ? (
          <div className="loading-state" role="status">Loading your settings…</div>
        ) : profile && (
          <div className="settings-grid">
            <section className="data-panel settings-panel" aria-labelledby="profile-title">
              <div className="panel-heading">
                <div>
                  <span className="setup-kicker">Personal details</span>
                  <h2 id="profile-title">Profile</h2>
                </div>
              </div>
              <form className="settings-form" onSubmit={saveProfile}>
                <label className="form-field" htmlFor="profile-name">
                  <span>Display name</span>
                  <input
                    autoComplete="name"
                    id="profile-name"
                    maxLength={100}
                    minLength={2}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                    value={displayName}
                  />
                </label>
                <label className="form-field" htmlFor="profile-email">
                  <span>Email address</span>
                  <input autoComplete="email" id="profile-email" readOnly value={profile.email} />
                </label>
                <label className="form-field" htmlFor="profile-avatar">
                  <span>Profile picture URL <small>(optional)</small></span>
                  <input
                    id="profile-avatar"
                    maxLength={500}
                    onChange={(event) => setAvatarUrl(event.target.value)}
                    placeholder="https://example.com/photo.jpg"
                    type="url"
                    value={avatarUrl}
                  />
                </label>
                <p className="field-hint">Use a publicly accessible HTTPS image URL. Image uploads are not configured.</p>
                <button className="primary-action" disabled={busy} type="submit">
                  Save profile
                </button>
              </form>
            </section>

            <section className="data-panel settings-panel" aria-labelledby="password-title">
              <div className="panel-heading">
                <div>
                  <span className="setup-kicker">Keep your account secure</span>
                  <h2 id="password-title">Change password</h2>
                </div>
              </div>
              <form className="settings-form" onSubmit={changePassword}>
                <label className="form-field" htmlFor="current-password">
                  <span>Current password</span>
                  <input
                    autoComplete="current-password"
                    id="current-password"
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    required
                    type="password"
                    value={currentPassword}
                  />
                </label>
                <label className="form-field" htmlFor="new-password">
                  <span>New password</span>
                  <input
                    autoComplete="new-password"
                    id="new-password"
                    minLength={12}
                    onChange={(event) => setNewPassword(event.target.value)}
                    required
                    type="password"
                    value={newPassword}
                  />
                </label>
                <label className="form-field" htmlFor="confirm-password">
                  <span>Confirm new password</span>
                  <input
                    autoComplete="new-password"
                    id="confirm-password"
                    minLength={12}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                    type="password"
                    value={confirmPassword}
                  />
                </label>
                <p className="field-hint">Password changes sign you out of all active sessions.</p>
                <button className="primary-action" disabled={busy} type="submit">
                  Update password
                </button>
              </form>
            </section>

            <section className="data-panel settings-panel session-panel" aria-labelledby="session-title">
              <div>
                <span className="setup-kicker">Current session</span>
                <h2 id="session-title">Sign out</h2>
                <p>End this session on the current device.</p>
              </div>
              <button className="quiet-button" disabled={busy} onClick={() => void logOut()} type="button">
                Sign out
              </button>
            </section>
          </div>
        )}
      </main>
    </WorkspaceShell>
  );
}
