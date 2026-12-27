import { ForgotPasswordForm } from "../_components/password-reset-form";
import { AuthLayout } from "../_components/auth-layout";

export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      description="Enter your account email and we'll send instructions if it matches an account."
      title="Reset your password."
    >
      <ForgotPasswordForm />
    </AuthLayout>
  );
}
