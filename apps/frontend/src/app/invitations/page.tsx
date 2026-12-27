"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { apiRequest } from "../../lib/api";
import { homeForRole, roleLabel } from "../../lib/organization-role";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type InvitationPreview = {
  organization_id: string;
  organization_name: string;
  email: string;
  role: string;
  expires_at: string;
};

type Account = {
  email: string;
};

function InvitationContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") ?? "";
  const [invitation, setInvitation] = useState<InvitationPreview | null>(null);
  const [accountStatus, setAccountStatus] = useState<
    "checking" | "signed-out" | "matching" | "mismatched"
  >("checking");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;

    async function loadInvitation() {
      if (!token) {
        setError("This invitation link is missing its token.");
        setLoading(false);
        return;
      }
      try {
        const [previewResponse, accountResponse] = await Promise.all([
          fetch(`${apiUrl}/api/v1/invitations/${encodeURIComponent(token)}`),
          fetch(`${apiUrl}/api/v1/users/me`, { credentials: "include" }),
        ]);
        const previewPayload = (await previewResponse.json()) as InvitationPreview & { detail?: string };
        if (!previewResponse.ok) {
          throw new Error(previewPayload.detail ?? "This invitation is invalid or has expired.");
        }
        if (!disposed) setInvitation(previewPayload);

        if (accountResponse.status === 401) {
          if (!disposed) setAccountStatus("signed-out");
        } else if (accountResponse.ok) {
          const account = (await accountResponse.json()) as Account;
          const matches = account.email.toLowerCase() === previewPayload.email.toLowerCase();
          if (!disposed) setAccountStatus(matches ? "matching" : "mismatched");
          if (!matches && !disposed) {
            setError(`Sign in with ${previewPayload.email} to accept this invitation.`);
          }
        } else {
          throw new Error("Your account could not be checked.");
        }
      } catch (caught) {
        if (!disposed) {
          setError(caught instanceof Error ? caught.message : "This invitation could not be loaded.");
        }
      } finally {
        if (!disposed) setLoading(false);
      }
    }

    void loadInvitation();
    return () => {
      disposed = true;
    };
  }, [token]);

  async function respond(action: "accept" | "reject") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await apiRequest<{
        organization_id?: string;
        role?: string;
        status: string;
      }>(`/invitations/${encodeURIComponent(token)}/${action}`, {
        method: "POST",
      });
      if (action === "accept" && result.organization_id && result.role) {
        localStorage.setItem("taskflow:organization", result.organization_id);
        router.replace(homeForRole(result.role));
        router.refresh();
        return;
      }
      setMessage("Invitation declined.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This invitation could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  const invitationReturn = `/invitations?token=${encodeURIComponent(token)}`;

  return (
    <main className="auth-page">
      <Link className="auth-brand" href="/" aria-label="TaskFlow home">
        <span className="brand-mark">T</span>
        <span className="brand-copy">
          <strong>taskflow</strong>
          <span>by ValyrianCraft</span>
        </span>
      </Link>
      <section className="auth-card" aria-labelledby="invite-title">
        <span className="setup-kicker">Team invitation</span>
        <h1 id="invite-title">Join your team.</h1>
        {loading && <p aria-live="polite">Checking your invitation…</p>}
        {invitation && (
          <div className="invite-actions">
            <p>
              You&apos;re invited to <strong>{invitation.organization_name}</strong> as a{" "}
              <strong>{roleLabel(invitation.role)}</strong>.
            </p>
            <p className="auth-description">Invitation for {invitation.email}</p>
            {accountStatus === "signed-out" && (
              <>
                <Link
                  className="primary-action auth-submit"
                  href={`/invitation-register?token=${encodeURIComponent(token)}`}
                >
                  Create account and join
                </Link>
                <Link
                  className="text-link"
                  href={`/login?returnTo=${encodeURIComponent(invitationReturn)}`}
                >
                  Already have an account? Sign in
                </Link>
              </>
            )}
            {accountStatus === "matching" && (
              <>
                <button
                  className="primary-action auth-submit"
                  disabled={busy}
                  onClick={() => void respond("accept")}
                  type="button"
                >
                  {busy ? "Updating…" : "Accept invitation"}
                </button>
                <button
                  className="quiet-button"
                  disabled={busy}
                  onClick={() => void respond("reject")}
                  type="button"
                >
                  Decline invitation
                </button>
              </>
            )}
            {accountStatus === "checking" && !loading && !error && (
              <p role="status">Checking the signed-in account…</p>
            )}
            {accountStatus === "mismatched" && (
              <Link
                className="text-link"
                href={`/login?returnTo=${encodeURIComponent(invitationReturn)}`}
              >
                Sign in with the invited email
              </Link>
            )}
          </div>
        )}
        {message && <p className="form-success" role="status">{message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

export default function InvitationPage() {
  return (
    <Suspense fallback={<main className="auth-page"><p role="status">Loading invitation…</p></main>}>
      <InvitationContent />
    </Suspense>
  );
}
