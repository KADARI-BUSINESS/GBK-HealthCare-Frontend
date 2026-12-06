import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { loginStaff, type StaffSession } from "../../auth/staffSession";
import {
  AuthButton,
  AuthError,
  EmailField,
  PasswordField,
  UnifiedLoginLayout,
} from "../auth/UnifiedLogin";

function StaffLogin({ onLogin, logoutError, sessionNotice }: { onLogin: (session: StaffSession) => Promise<void>; logoutError: string; sessionNotice: string }) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const fields = new FormData(event.currentTarget);
    const submittedEmail = String(fields.get("email") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    setError("");
    submitting.current = true;
    setLoading(true);
    try {
      await onLogin(await loginStaff(submittedEmail, submittedPassword));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Staff sign-in failed.");
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  return (
    <UnifiedLoginLayout
      portal="STAFF"
      portalIcon="users"
      portalHeading="Welcome back"
      cardDescription="Sign in to access your assigned clinic responsibilities."
    >
      {logoutError && <AuthError>{logoutError}</AuthError>}
      {!logoutError && !error && sessionNotice && <AuthError>{sessionNotice}</AuthError>}
      <form className="unified-auth-form" onSubmit={(event) => void submit(event)}>
        <EmailField
          id="staff-email"
          disabled={loading}
        />
        <PasswordField
          id="staff-password"
          disabled={loading}
        />
        {error && <AuthError>{error}</AuthError>}
        <AuthButton loading={loading} idleText="Sign in to Staff Portal" />
      </form>
      <p className="unified-auth-account-note">
        Staff accounts and access permissions are managed by your clinic administrator.
      </p>
    </UnifiedLoginLayout>
  );
}

export default StaffLogin;
