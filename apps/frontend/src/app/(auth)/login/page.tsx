import { Suspense } from "react";

import { AuthForm } from "../_components/auth-form";
import { AuthLayout } from "../_components/auth-layout";

export default function LoginPage() {
  return (
    <AuthLayout
      description="Sign in to pick up where your team left off."
      title="Welcome back."
    >
      <Suspense fallback={<p role="status">Loading sign in…</p>}>
        <AuthForm mode="login" />
      </Suspense>
    </AuthLayout>
  );
}
