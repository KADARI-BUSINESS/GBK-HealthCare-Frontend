import { useRef, useState, type FormEvent } from "react";
import { API_BASE_URL } from "../config/api";
import { setAccessToken, setCsrfToken } from "../auth/session";
import DoctorRegistration from "./DoctorRegistration";
import {
  AuthButton,
  AuthError,
  EmailField,
  PasswordField,
  UnifiedLoginLayout,
} from "./auth/UnifiedLogin";

type DoctorLoginProps = {
  onLogin: (accessToken: string, email: string) => void;
  logoutError: string;
};

type LoginResponse = {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
  csrfToken: string;
};

function DoctorLogin({ onLogin, logoutError }: DoctorLoginProps) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [showRegistration, setShowRegistration] = useState(false);

  if (showRegistration) {
    return <DoctorRegistration onBack={() => setShowRegistration(false)} />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;

    const fields = new FormData(event.currentTarget);
    const submittedEmail = String(fields.get("email") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    setError("");

    if (
      !submittedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submittedEmail)
    ) {
      setError("Please enter a valid email address.");
      return;
    }

    if (!submittedPassword) {
      setError("Please enter your password.");
      return;
    }

    submitting.current = true;
    setLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/doctor/login`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          email: submittedEmail,
          password: submittedPassword,
        }),
      });

      if (response.status === 401) {
        setError("Invalid email or password.");
        return;
      }

      if (!response.ok) {
        setError("Unable to sign in. Please try again.");
        return;
      }

      const result: LoginResponse = await response.json();

      if (!result.accessToken) {
        setError("Login response did not contain an access token.");
        return;
      }

      // Keep the access token in application memory.
      // Do not save it in localStorage or sessionStorage.
      setAccessToken(result.accessToken);
      setCsrfToken(result.csrfToken || null);
      onLogin(result.accessToken, submittedEmail);
    } catch {
      setError(
        "Cannot connect to the healthcare server. Please check that the backend is running.",
      );
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  return (
    <UnifiedLoginLayout
      portal="DOCTOR"
      portalIcon="stethoscope"
      portalHeading="Welcome back, Doctor"
      cardDescription="Sign in to continue to your clinical workspace."
      secondaryAction={
        <p className="unified-auth-extra">
          New doctor? <button type="button" disabled={loading} onClick={() => setShowRegistration(true)}>Register here</button>
        </p>
      }
    >
      {logoutError && <AuthError>{logoutError}</AuthError>}
      <form className="unified-auth-form" onSubmit={(event) => void handleSubmit(event)}>
        <EmailField
          id="doctor-email"
          label="Registered email address"
          placeholder="doctor@healthcare.org"
          disabled={loading}
        />
        <PasswordField
          id="doctor-password"
          disabled={loading}
        />
        {error && <AuthError>{error}</AuthError>}
        <AuthButton loading={loading} idleText="Sign in to Doctor Portal" />
      </form>
    </UnifiedLoginLayout>
  );
}

export default DoctorLogin;
