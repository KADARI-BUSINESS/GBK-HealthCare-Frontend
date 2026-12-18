import { useEffect, useState } from "react";
import { hasStaffAccessToken, loadStaffProfile, logoutStaff, restoreStaffSession, wasStaffLogoutConfirmed, type StaffProfile, type StaffSession } from "../../auth/staffSession";
import { BillingAttemptInProgressError, clearStaffBillingAttempts, hasActiveBillingAttemptRequest } from "../../api/billingIdempotency";
import StaffLogin from "./StaffLogin";
import StaffShell from "./StaffShell";
import "./StaffPortal.css";
import "./StaffTheme01D.css";

function StaffApp() {
  const [initialized, setInitialized] = useState(false); const [session, setSession] = useState<StaffSession | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null); const [error, setError] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [returnToPortalSelection, setReturnToPortalSelection] = useState(false);

  useEffect(() => {
    if (returnToPortalSelection) window.location.replace("/");
  }, [returnToPortalSelection]);

  useEffect(() => {
    const protectBackNavigation = (event: PageTransitionEvent) => {
      if (!event.persisted || hasStaffAccessToken()) return;
      setSession(null); setProfile(null);
      window.location.replace(wasStaffLogoutConfirmed() ? "/" : "/staff/login");
    };
    window.addEventListener("pageshow", protectBackNavigation);
    return () => window.removeEventListener("pageshow", protectBackNavigation);
  }, []);
  useEffect(() => {
    let alive = true;
    void restoreStaffSession().then(async (restored) => {
      if (!restored) return;
      const identity = await loadStaffProfile();
      if (alive) { setSession({ accessToken: restored.accessToken, email: restored.email, roles: identity.roles }); setProfile(identity); }
    }).catch((cause) => { if (alive) setError(cause instanceof Error ? cause.message : "Could not verify staff access."); })
      .finally(() => { if (alive) setInitialized(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const expired = () => { setSession(null); setProfile(null); setError("Your Staff session expired or access was revoked. Sign in again."); window.history.replaceState({}, "", "/staff/login"); };
    window.addEventListener("gbk-staff-session-expired", expired);
    return () => window.removeEventListener("gbk-staff-session-expired", expired);
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    let request = 0;
    function revalidate() {
      const current = ++request;
      void loadStaffProfile().then((identity) => {
        if (active && current === request) setProfile(identity);
      }).catch(() => {
        if (active && current === request) window.dispatchEvent(new Event("gbk-staff-session-expired"));
      });
    }
    window.addEventListener("focus", revalidate);
    const timer = window.setInterval(revalidate, 30_000);
    return () => {
      active = false;
      window.removeEventListener("focus", revalidate);
      window.clearInterval(timer);
    };
  }, [session]);

  async function signOut() {
    if (signingOut) return;
    if (profile && hasActiveBillingAttemptRequest(profile.staffId)) {
      setError("A payment or refund request is still in progress. Wait for it to finish before signing out.");
      return;
    }
    setSigningOut(true);
    setLogoutError("");
    let cleanupWarning = "";
    try {
      if (profile) clearStaffBillingAttempts(profile.staffId);
    } catch (cause) {
      if (cause instanceof BillingAttemptInProgressError) {
        setSigningOut(false);
        setError(cause.message);
        return;
      }
      cleanupWarning = cause instanceof Error
        ? `Signed out, but pending billing retry keys could not be cleared: ${cause.message}`
        : "Signed out, but pending billing retry keys could not be cleared from this tab.";
    }
    try {
      await logoutStaff();
      setSession(null); setProfile(null); setError("");
      if (cleanupWarning) {
        setSigningOut(false);
        setLogoutError(cleanupWarning);
        window.history.replaceState({}, "", "/staff/login");
        return;
      }
      setReturnToPortalSelection(true);
    } catch (cause) {
      setSigningOut(false);
      setSession(null); setProfile(null); setError("");
      const logoutFailure = cause instanceof Error ? cause.message : "Staff logout could not be confirmed. Your local session was cleared; the server session may still be active.";
      setLogoutError(cleanupWarning ? `${cleanupWarning} ${logoutFailure}` : logoutFailure);
      window.history.replaceState({}, "", "/staff/login");
    }
  }
  async function onLogin(next: StaffSession) {
    try {
      const identity = await loadStaffProfile(); setSession({ ...next, roles: identity.roles }); setProfile(identity); setError(""); setLogoutError("");
      window.history.replaceState({}, "", "/staff/dashboard");
    } catch (cause) { await logoutStaff(); throw new Error(cause instanceof Error ? cause.message : "Could not verify staff account.", { cause }); }
  }

  if (returnToPortalSelection || (!initialized && !session)) {
    return <main className="staff-loading" role="status">
      <span className="staff-spinner" aria-hidden="true" />
      {returnToPortalSelection ? "Signing out..." : "Verifying staff session..."}
    </main>;
  }
  if (!session || !profile) return <StaffLogin onLogin={onLogin} logoutError={logoutError} sessionNotice={error} />;
  return <StaffShell key={profile.staffId} profile={profile} error={error} signingOut={signingOut} onSignOut={signOut} />;
}
export default StaffApp;
