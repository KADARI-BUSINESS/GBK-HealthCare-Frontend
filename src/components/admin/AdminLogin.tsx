import { useRef, useState, type FormEvent } from "react";
import { loginAdmin } from "../../auth/adminSession";
import {
  AuthButton,
  AuthError,
  EmailField,
  PasswordField,
  UnifiedLoginLayout,
} from "../auth/UnifiedLogin";

type Props = { onLogin: (session: { accessToken: string; adminEmail: string }) => void; sessionError: string; logoutError: string; onRetry: () => void };

function AdminLogin({ onLogin, sessionError, logoutError, onRetry }: Props) {
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;

    const fields = new FormData(event.currentTarget);
    const submittedEmail = String(fields.get("email") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    setError("");
    submitting.current = true;
    setLoading(true);
    try {
      const session = await loginAdmin(submittedEmail, submittedPassword);
      onLogin({ accessToken: session.accessToken, adminEmail: session.adminEmail });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Admin sign-in failed. Try again.");
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <UnifiedLoginLayout
      portal="ADMIN"
      portalIcon="shield"
      portalHeading="Welcome back"
      cardDescription="Sign in to manage your clinic, doctors and staff."
    >
      {logoutError && <AuthError>{logoutError}</AuthError>}
      {sessionError && (
        <AuthError>
          <span>{sessionError}</span>{" "}
          <button type="button" onClick={onRetry}>Retry</button>
        </AuthError>
      )}
      <form className="unified-auth-form" onSubmit={(event) => void submit(event)}>
        <EmailField
          id="admin-email"
          placeholder="admin@healthcare.org"
          disabled={loading}
        />
        <PasswordField
          id="admin-password"
          disabled={loading}
        />
        {error && <AuthError>{error}</AuthError>}
        <AuthButton loading={loading} idleText="Sign in to Admin Portal" />
      </form>
    </UnifiedLoginLayout>
  );
}

export default AdminLogin;
