"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

import { apiRequest } from "../../../lib/api";
import { homeForRole, roleLabel } from "../../../lib/organization-role";

type InvitationPreview = {
  organization_id: string;
  organization_name: string;
  email: string;
  role: string;
  expires_at: string;
};

type InvitationRegistration = {
  organization_id: string;
  role: string;
};

export function InvitationRegistrationForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") ?? "";
  const [invitation, setInvitation] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    if (!token) {
      return () => {
        disposed = true;
      };
    }

    apiRequest<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`)
      .then((result) => {
        if (!disposed) setInvitation(result);
      })
      .catch((caught: unknown) => {
        if (!disposed) {
          setError(caught instanceof Error ? caught.message : "This invitation could not be loaded.");
        }
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });

    return () => {
      disposed = true;
    };
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !invitation) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<InvitationRegistration>(
        `/invitations/${encodeURIComponent(token)}/register`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            display_name: String(form.get("display_name") ?? ""),
            password: String(form.get("password") ?? ""),
          }),
        },
      );
      localStorage.setItem("taskflow:organization", result.organization_id);
      router.replace(homeForRole(result.role));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your account could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {token && loading && <p aria-live="polite">Checking your invitation…</p>}
      {invitation && (
        <>
          <p className="auth-description">
            You&apos;re joining <strong>{invitation.organization_name}</strong> as a{" "}
            <strong>{roleLabel(invitation.role)}</strong>.
          </p>
          <form className="auth-form" onSubmit={submit}>
            <div className="form-field">
              <label htmlFor="invited-email">Invited email</label>
              <input autoComplete="email" id="invited-email" readOnly value={invitation.email} />
            </div>
            <div className="form-field">
              <label htmlFor="display_name">Your name</label>
              <input
                autoComplete="name"
                id="display_name"
                maxLength={100}
                minLength={2}
                name="display_name"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="password">Choose a password</label>
              <input
                autoComplete="new-password"
                id="password"
                maxLength={128}
                minLength={12}
                name="password"
                required
                type="password"
              />
              <span className="field-hint">Use at least 12 characters.</span>
            </div>
            {error && error.includes("already exists") ? (
              <p className="form-error" role="alert">
                An account already exists for this email.{" "}
                <Link href={`/login?returnTo=${encodeURIComponent(`/invitations?token=${token}`)}`}>
                  Sign in to accept the invitation
                </Link>
                .
              </p>
            ) : error ? <p className="form-error" role="alert">{error}</p> : null}
            <button className="primary-action auth-submit" disabled={busy} type="submit">
              {busy ? "Creating your account…" : "Create account and join"}
            </button>
          </form>
        </>
      )}
      {(!token || (!loading && !invitation && error)) && (
        <p className="form-error" role="alert">
          {token ? error : "This invitation link is missing its token."}
        </p>
      )}
      <p className="auth-switch">
        Already have an account?{" "}
        <Link href={`/login?returnTo=${encodeURIComponent(`/invitations?token=${token}`)}`}>
          Sign in to accept
        </Link>
      </p>
    </div>
  );
}
