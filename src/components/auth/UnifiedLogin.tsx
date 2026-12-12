import { useState, type ReactNode } from "react";
import "./unified-login.css";

import { PortalBranding } from "../PortalBranding";
import { PortalIcon, type PortalIconName } from "../PortalIcon";

type UnifiedLoginLayoutProps = {
  portal: "ADMIN" | "DOCTOR" | "STAFF";
  portalIcon: PortalIconName;
  portalHeading: string;
  cardDescription: string;
  children: ReactNode;
  secondaryAction?: ReactNode;
};

export function UnifiedLoginLayout({
  portal, portalIcon, portalHeading, cardDescription, children, secondaryAction,
}: UnifiedLoginLayoutProps) {
  return (
    <main className="unified-auth-page">
      <PortalBranding signIn />
      <section className="unified-auth-form-panel" aria-label={`${portal} sign in`}>
        <div className="unified-auth-secure">
          <LockIcon />
          Secure access
        </div>
        <div className="unified-auth-card">
          <header className="unified-auth-card-header">
            <span className="unified-auth-portal-icon"><PortalIcon name={portalIcon} /></span>
            <span className="unified-auth-portal-name">{portal} PORTAL</span>
            <h1>{portalHeading}</h1>
            <p>{cardDescription}</p>
          </header>
          {children}
          <div className="unified-auth-navigation">
            <a className="unified-auth-link" href="/">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
              Back to portal selection
            </a>
            {secondaryAction}
          </div>
        </div>
        <footer className="unified-auth-footer">
          <span>&copy; {new Date().getFullYear()} GBK HealthCare</span>
          <span>Care, connected.</span>
        </footer>
      </section>
    </main>
  );
}

function LockIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
    </svg>
  );
}

type EmailFieldProps = {
  id: string;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
  maxLength?: number;
};

export function EmailField({
  id,
  disabled = false,
  label = "Email address",
  placeholder = "name@healthcare.org",
  maxLength = 160,
}: EmailFieldProps) {
  return (
    <div className="unified-auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="unified-auth-input-wrap">
        <svg className="unified-auth-input-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="3" stroke="currentColor" strokeWidth="1.7" />
          <path d="m4 7 8 6 8-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <input
          id={id}
          name="email"
          type="email"
          autoComplete="username"
          maxLength={maxLength}
          required
          placeholder={placeholder}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

type PasswordFieldProps = {
  id: string;
  disabled?: boolean;
  maxLength?: number;
};

export function PasswordField({
  id,
  disabled = false,
  maxLength = 128,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="unified-auth-field">
      <label htmlFor={id}>Password</label>
      <div className="unified-auth-input-wrap">
        <LockIcon className="unified-auth-input-icon" />
        <input
          id={id}
          name="password"
          type={visible ? "text" : "password"}
          autoComplete="current-password"
          maxLength={maxLength}
          required
          placeholder="Enter your password"
          disabled={disabled}
        />
        <button
          className="unified-auth-password-toggle"
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={id}
          disabled={disabled}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

type AuthButtonProps = { loading: boolean; idleText: string; loadingText?: string };

export function AuthButton({ loading, idleText, loadingText = "Signing in securely..." }: AuthButtonProps) {
  return (
    <button className="unified-auth-submit" type="submit" disabled={loading} aria-busy={loading}>
      {loading && <span className="unified-auth-spinner" aria-hidden="true" />}
      {loading ? loadingText : idleText}
      {!loading && <span className="unified-auth-submit-arrow" aria-hidden="true">→</span>}
    </button>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return <div className="unified-auth-error" role="alert">{children}</div>;
}
