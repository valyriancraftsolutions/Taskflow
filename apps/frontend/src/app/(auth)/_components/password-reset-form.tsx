"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function ForgotPasswordForm() {
  const [message, setMessage] = useState("");
  const [developmentToken, setDevelopmentToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setDevelopmentToken("");
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    try {
      const response = await fetch(`${apiUrl}/api/v1/auth/password/forgot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as {
        detail?: string;
        message?: string;
        development_reset_token?: string | null;
      };
      if (!response.ok) {
        throw new Error(result.detail ?? "Password reset could not be requested.");
      }
      setMessage(result.message ?? "If an account exists, instructions will be sent.");
      setDevelopmentToken(result.development_reset_token ?? "");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Password reset could not be requested.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="form-field">
        <label htmlFor="email">Work email</label>
        <input autoComplete="email" id="email" name="email" required type="email" />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-success" role="status">{message}</p>}
      {developmentToken && (
        <p className="development-token">
          Local development reset token: <code>{developmentToken}</code>
        </p>
      )}
      <button className="primary-action auth-submit" disabled={busy} type="submit">
        {busy ? "Sending…" : "Send reset instructions"}
      </button>
      <p className="auth-switch"><Link href="/login">Back to sign in</Link></p>
    </form>
  );
}

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const resetToken = String(form.get("token") ?? "").trim();
    const newPassword = String(form.get("new_password") ?? "");
    const confirmation = String(form.get("confirm_password") ?? "");
    if (newPassword !== confirmation) {
      setError("The passwords do not match.");
      setBusy(false);
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/api/v1/auth/password/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken, new_password: newPassword }),
      });
      if (!response.ok) {
        const result = (await response.json()) as { detail?: string };
        throw new Error(result.detail ?? "Password reset could not be completed.");
      }
      setComplete(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Password reset could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  if (complete) {
    return (
      <div className="auth-form">
        <p className="form-success" role="status">Your password has been changed. Sign in with your new password.</p>
        <Link className="primary-action auth-submit" href="/login">Go to sign in</Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <div className="form-field">
        <label htmlFor="token">Reset token</label>
        <input
          id="token"
          name="token"
          minLength={20}
          onChange={(event) => setToken(event.target.value)}
          required
          value={token}
        />
      </div>
      <div className="form-field">
        <label htmlFor="new_password">New password</label>
        <input
          autoComplete="new-password"
          id="new_password"
          minLength={12}
          name="new_password"
          required
          type="password"
        />
      </div>
      <div className="form-field">
        <label htmlFor="confirm_password">Confirm new password</label>
        <input
          autoComplete="new-password"
          id="confirm_password"
          minLength={12}
          name="confirm_password"
          required
          type="password"
        />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-action auth-submit" disabled={busy} type="submit">
        {busy ? "Updating…" : "Reset password"}
      </button>
    </form>
  );
}
