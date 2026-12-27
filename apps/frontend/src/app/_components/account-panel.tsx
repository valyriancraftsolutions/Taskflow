"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Organization = {
  id: string;
  name: string;
  slug: string;
  role: string;
};

type Account = {
  id: string;
  email: string;
  display_name: string;
  organizations: Organization[];
};

function readCookie(name: string): string | undefined {
  return document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function AccountPanel() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [organizationName, setOrganizationName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const loadAccount = async () => {
      try {
        const response = await fetch(`${apiUrl}/api/v1/users/me`, {
          credentials: "include",
        });
        if (response.status === 401) {
          setAccount(null);
          return;
        }
        if (!response.ok) {
          throw new Error("Your workspace could not be loaded. Please try again.");
        }
        setAccount((await response.json()) as Account);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Your workspace could not be loaded. Please try again.",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadAccount();
  }, []);

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const csrfToken = readCookie("taskflow_csrf");
      if (!csrfToken) {
        throw new Error("Your session needs to be refreshed. Please sign in again.");
      }
      const response = await fetch(`${apiUrl}/api/v1/organizations`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ name: organizationName }),
      });
      const result = (await response.json()) as Organization & { detail?: string };
      if (!response.ok) {
        throw new Error(result.detail ?? "The organization could not be created.");
      }
      setAccount((current) =>
        current
          ? {
              ...current,
              organizations: [...current.organizations, result],
            }
          : current,
      );
      setOrganizationName("");
      setNotice(`${result.name} is ready. You are its owner.`);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The organization could not be created.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const csrfToken = readCookie("taskflow_csrf");
      if (!csrfToken) {
        throw new Error("Your session needs to be refreshed. Please sign in again.");
      }
      const response = await fetch(`${apiUrl}/api/v1/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (!response.ok) {
        throw new Error("You could not be signed out. Please try again.");
      }
      setAccount(null);
      setNotice("You are signed out.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "You could not be signed out.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="account-panel" aria-live="polite">
        <span className="setup-kicker">Your account</span>
        <p>Checking your secure session…</p>
      </div>
    );
  }

  if (!account) {
    return (
      <div className="account-panel" aria-labelledby="account-title">
        <span className="setup-kicker">Get started</span>
        <h2 id="account-title">Bring your team into TaskFlow.</h2>
        <p>
          Create an account to set up your organization. Your projects and team
          data will stay private to your workspace.
        </p>
        <div className="setup-actions">
          <Link className="primary-action" href="/register">
            Create an account
          </Link>
          <Link className="text-link" href="/login">
            Sign in <span aria-hidden="true">→</span>
          </Link>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <div className="account-panel" aria-labelledby="account-title">
      <div className="account-panel-heading">
        <div>
          <span className="setup-kicker">Your account</span>
          <h2 id="account-title">Welcome, {account.display_name}.</h2>
          <p>{account.email}</p>
        </div>
        <button className="quiet-button" type="button" onClick={signOut} disabled={busy}>
          {busy ? "Working…" : "Sign out"}
        </button>
      </div>

      {account.organizations.length === 0 ? (
        <form className="organization-form" onSubmit={createOrganization}>
          <label htmlFor="organization-name">Create your organization</label>
          <div className="organization-form-row">
            <input
              id="organization-name"
              name="organization-name"
              autoComplete="organization"
              maxLength={120}
              minLength={2}
              onChange={(event) => setOrganizationName(event.target.value)}
              placeholder="e.g. Northstar Studio"
              required
              value={organizationName}
            />
            <button className="primary-action" disabled={busy} type="submit">
              {busy ? "Creating…" : "Create organization"}
            </button>
          </div>
          <span className="field-hint">
            You will become the organization owner. You can invite teammates next.
          </span>
        </form>
      ) : (
        <div className="organization-list">
          <span className="field-label">Your organizations</span>
          {account.organizations.map((organization) => (
            <div className="organization-row" key={organization.id}>
              <span className="organization-avatar" aria-hidden="true">
                {organization.name.charAt(0).toUpperCase()}
              </span>
              <span className="organization-row-copy">
                <strong>{organization.name}</strong>
                <span>{organization.slug}</span>
              </span>
              <span className="role-pill">{organization.role.replace("_", " ")}</span>
            </div>
          ))}
          <p className="field-hint">
            Project and task features will be available as the next workflow phases are completed.
          </p>
        </div>
      )}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
