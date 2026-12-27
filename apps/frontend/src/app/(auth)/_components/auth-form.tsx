"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { homeForRole } from "../../../lib/organization-role";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

function invitationReturnTo(value: string): string {
  if (!value.startsWith("/")) return "";
  const url = new URL(value, "http://taskflow.invalid");
  const token = url.searchParams.get("token");
  if (url.origin !== "http://taskflow.invalid" || url.pathname !== "/invitations" || !token) {
    return "";
  }
  return `/invitations?token=${encodeURIComponent(token)}`;
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRegister = mode === "register";
  const returnTo = searchParams.get("returnTo") ?? "";
  const invitationToken = searchParams.get("token") ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isRegister && invitationToken) {
      router.replace(`/invitation-register?token=${encodeURIComponent(invitationToken)}`);
    }
  }, [invitationToken, isRegister, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRegister && invitationToken) {
      router.replace(`/invitation-register?token=${encodeURIComponent(invitationToken)}`);
      return;
    }
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };
    if (isRegister) {
      body.display_name = String(form.get("display_name") ?? "");
    }

    try {
      const response = await fetch(`${apiUrl}/api/v1/auth/${mode}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { detail?: string };
      if (!response.ok) {
        throw new Error(result.detail ?? "Your request could not be completed.");
      }
      if (isRegister) {
        router.push("/login?registered=1");
      } else {
        const safeReturnTo = invitationReturnTo(returnTo);
        if (safeReturnTo) {
          router.replace(safeReturnTo);
        } else {
          const accountResponse = await fetch(`${apiUrl}/api/v1/users/me`, {
            credentials: "include",
          });
          if (!accountResponse.ok) {
            throw new Error("You are signed in, but your workspace could not be loaded.");
          }
          const account = (await accountResponse.json()) as {
            organizations: { id: string; role: string }[];
          };
          const savedId = localStorage.getItem("taskflow:organization");
          const organization = account.organizations.find((item) => item.id === savedId)
            ?? account.organizations[0];
          if (organization) {
            localStorage.setItem("taskflow:organization", organization.id);
            router.replace(homeForRole(organization.role));
          } else {
            router.replace("/");
          }
        }
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your request could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {isRegister && (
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
      )}
      <div className="form-field">
        <label htmlFor="email">Work email</label>
        <input
          autoComplete="email"
          id="email"
          name="email"
          required
          type="email"
        />
      </div>
      <div className="form-field">
        <label htmlFor="password">Password</label>
        <input
          autoComplete={isRegister ? "new-password" : "current-password"}
          id="password"
          maxLength={128}
          minLength={isRegister ? 12 : 1}
          name="password"
          required
          type="password"
        />
        {isRegister && (
          <span className="field-hint">Use at least 12 characters.</span>
        )}
      </div>
      {!isRegister && (
        <div className="auth-extra-link">
          <Link href="/forgot-password">Forgot password?</Link>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-action auth-submit" disabled={busy} type="submit">
        {busy ? "Please wait…" : isRegister ? "Create account" : "Sign in"}
      </button>
      <p className="auth-switch">
        {isRegister ? "Already have an account?" : "New to TaskFlow?"}{" "}
        <Link
          href={
            isRegister
              ? "/login"
              : invitationReturnTo(returnTo)
                ? `/invitation-register?token=${encodeURIComponent(
                    new URL(invitationReturnTo(returnTo), "http://taskflow.invalid")
                      .searchParams.get("token") ?? "",
                  )}`
                : "/register"
          }
        >
          {isRegister ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
