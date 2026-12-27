import { Suspense } from "react";

import { ResetPasswordForm } from "../_components/password-reset-form";
import { AuthLayout } from "../_components/auth-layout";

export default function ResetPasswordPage() {
  return (
    <AuthLayout
      description="Use your single-use reset token to choose a new password."
      title="Choose a new password."
    >
      <Suspense fallback={<p role="status">Loading reset form…</p>}>
        <ResetPasswordForm />
      </Suspense>
    </AuthLayout>
  );
}
