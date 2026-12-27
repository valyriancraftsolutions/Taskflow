import { Suspense } from "react";

import { AuthLayout } from "../_components/auth-layout";
import { InvitationRegistrationForm } from "../_components/invitation-registration-form";

export default function InvitationRegisterPage() {
  return (
    <AuthLayout
      description="Create your account with a password only you know."
      title="Join your workspace."
    >
      <Suspense fallback={<p role="status">Loading invitation…</p>}>
        <InvitationRegistrationForm />
      </Suspense>
    </AuthLayout>
  );
}
