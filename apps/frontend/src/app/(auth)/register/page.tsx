import { Suspense } from "react";

import { AuthForm } from "../_components/auth-form";
import { AuthLayout } from "../_components/auth-layout";

export default function RegisterPage() {
  return (
    <AuthLayout
      description="Create your account and bring your team's work into one place."
      title="Start with TaskFlow."
    >
      <Suspense fallback={<p role="status">Loading registration…</p>}>
        <AuthForm mode="register" />
      </Suspense>
    </AuthLayout>
  );
}
