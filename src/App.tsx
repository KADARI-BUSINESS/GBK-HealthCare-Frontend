import { clinicCalendarDate } from "./components/common/clinicCalendarDate";
import { getDoctorOpdQueue, type DoctorOpdQueueItem } from "./api/doctorOpd";
import { useEffect, useRef, useState } from "react";
import "./App.css";
import "./DoctorPortal.css";
import { API_BASE_URL } from "./config/api";
import { scheduleEffect } from "./components/common/scheduleEffect";
import DoctorLogin from "./components/DoctorLogin";
import Navbar from "./components/Navbar";
import PatientRecords from "./components/PatientRecords";
import FollowUpManagement from "./components/FollowUpManagement";
import TodaysVisits from "./components/TodaysVisits";
import AppearanceSettings from "./components/AppearanceSettings";
import DoctorOpdWorkspace, { type OverviewQueueTarget } from "./components/DoctorOpdWorkspace";
import { ACCENT_THEME_STORAGE_KEY, DEFAULT_ACCENT_THEME, isAccentThemeId, type AccentThemeId } from "./theme";
import { authenticatedFetch, endSession, hasAccessToken, restoreSession, wasLogoutConfirmed } from "./auth/session";
import {
  cacheDashboardStats,
  clearDashboardStatsCache,
  type DashboardStats,
} from "./dashboardStatsCache";

export type Section = "dashboard" | "records" | "follow-ups" | "todays-visits" | "consultation-queue" | "settings";

type DashboardActivity = {
  id: number;
  actionType:
    | "PATIENT_REGISTERED"
    | "VISIT_RECORDED"
    | "FOLLOW_UP_SCHEDULED"
    | "FOLLOW_UP_RESCHEDULED"
    | "FOLLOW_UP_COMPLETED"
    | "FOLLOW_UP_CANCELLED";
  entityType: "PATIENT" | "VISIT" | "FOLLOW_UP";
  entityId: number;
  occurredAt: string;
};

const activityLabels: Record<DashboardActivity["actionType"], string> = {
  PATIENT_REGISTERED: "Registered a new patient",
  VISIT_RECORDED: "Recorded a clinical visit",
  FOLLOW_UP_SCHEDULED: "Scheduled a follow-up",
  FOLLOW_UP_RESCHEDULED: "Rescheduled a follow-up",
  FOLLOW_UP_COMPLETED: "Completed a follow-up",
  FOLLOW_UP_CANCELLED: "Cancelled a follow-up",
};

const activityIcons: Record<DashboardActivity["actionType"], string> = {
  PATIENT_REGISTERED: "+",
  VISIT_RECORDED: "▤",
  FOLLOW_UP_SCHEDULED: "◷",
  FOLLOW_UP_RESCHEDULED: "↻",
  FOLLOW_UP_COMPLETED: "✓",
  FOLLOW_UP_CANCELLED: "×",
};

const activityRequestsByDoctor = new Map<string, Promise<DashboardActivity[]>>();

type DoctorProfile = {
  doctorId: number;
  fullName: string;
  email: string;
};

function isDoctorProfile(value: unknown): value is DoctorProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Partial<DoctorProfile>;
  return Number.isSafeInteger(profile.doctorId) && Number(profile.doctorId) > 0
    && typeof profile.fullName === "string" && profile.fullName.trim().length > 0
    && typeof profile.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email);
}

function doctorInitials(fullName: string) {
  return fullName.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
}

function requestRecentActivity(doctorEmail: string, accessToken: string) {
  const pendingRequest = activityRequestsByDoctor.get(doctorEmail);
  if (pendingRequest) return pendingRequest;

  const request = authenticatedFetch(`${API_BASE_URL}/api/dashboard/activity?limit=8`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Activity unavailable (HTTP ${response.status}).`);
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error("The server returned an unexpected activity list.");
      return data as DashboardActivity[];
    })
    .finally(() => {
      if (activityRequestsByDoctor.get(doctorEmail) === request) {
        activityRequestsByDoctor.delete(doctorEmail);
      }
    });
  activityRequestsByDoctor.set(doctorEmail, request);
  return request;
}

function App() {
  const [accentTheme, setAccentTheme] = useState<AccentThemeId>(() => {
    try {
      const stored = localStorage.getItem(ACCENT_THEME_STORAGE_KEY);
      return isAccentThemeId(stored) ? stored : DEFAULT_ACCENT_THEME;
    } catch { return DEFAULT_ACCENT_THEME; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = accentTheme;
    try { localStorage.setItem(ACCENT_THEME_STORAGE_KEY, accentTheme); } catch { /* Keep the selected theme for this session if storage is unavailable. */ }
  }, [accentTheme]);
  const initialParams = new URLSearchParams(window.location.search);
  const initialSection = initialParams.get("section");
  const [activeSection, setActiveSection] = useState<Section>(initialSection === "records" || initialSection === "follow-ups" || initialSection === "todays-visits" || initialSection === "consultation-queue" ? initialSection : "dashboard");
  const [overviewQueueTarget, setOverviewQueueTarget] = useState<OverviewQueueTarget | null>(null);
  const [followUpsToday, setFollowUpsToday] = useState(false);
  const consultationLeaveGuard = useRef<((leavingPage?: boolean) => Promise<boolean>) | null>(null);
  const signOutPending = useRef(false);
  const [activityTarget, setActivityTarget] = useState<{ type: "patient" | "visit" | "follow-up"; id: number } | null>(() => {
    for (const [key, type] of [["patientId", "patient"], ["visitId", "visit"], ["followUpId", "follow-up"]] as const) {
      const id = Number(initialParams.get(key));
      if (Number.isSafeInteger(id) && id > 0) return { type, id };
    }
    return null;
  });
  useEffect(() => {
    const restoreLocation = () => {
      setOverviewQueueTarget(null);
      setFollowUpsToday(false);
      const params = new URLSearchParams(window.location.search);
      const section = params.get("section");
      setActiveSection(section === "records" || section === "follow-ups" || section === "todays-visits" || section === "consultation-queue" ? section : "dashboard");
      const pair = params.has("patientId") ? ["patient", "patientId"] as const : params.has("visitId") ? ["visit", "visitId"] as const : params.has("followUpId") ? ["follow-up", "followUpId"] as const : null;
      const id = pair ? Number(params.get(pair[1])) : NaN;
      setActivityTarget(pair && Number.isSafeInteger(id) && id > 0 ? { type: pair[0], id } : null);
    };
    window.addEventListener("popstate", restoreLocation);
    return () => window.removeEventListener("popstate", restoreLocation);
  }, []);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [authRetry, setAuthRetry] = useState(0);
  const [doctorProfile, setDoctorProfile] = useState<DoctorProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileRetry, setProfileRetry] = useState(0);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [isCompactViewport, setIsCompactViewport] = useState(() => window.matchMedia("(max-width: 1023px)").matches);
  const [isMobileViewport, setIsMobileViewport] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem("gbk-sidebar-collapsed");
    return saved === null ? window.matchMedia("(max-width: 1023px)").matches : saved === "true";
  });

  useEffect(() => {
    let active = true;
    void restoreSession().then((session) => {
      if (!active) return;
      if (session) {
        setAccessToken(session.accessToken);
        setDoctorProfile(null);
        setProfileLoading(true);
      }
      setAuthInitialized(true);
    }).catch(() => {
      if (!active) return;
      setAuthError(true);
      setAuthInitialized(true);
    });
    return () => { active = false; };
  }, [authRetry]);

  useEffect(() => {
    if (!accessToken) return;

    let active = true;
    const controller = new AbortController();

    authenticatedFetch(`${API_BASE_URL}/api/doctors/me`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Doctor identity could not be verified.");
      const result: unknown = await response.json();
      if (!isDoctorProfile(result)) throw new Error("Doctor identity response was incomplete.");
      if (active) setDoctorProfile(result);
    }).catch((error: unknown) => {
      if (active && !(error instanceof DOMException && error.name === "AbortError")) {
        setDoctorProfile(null);
      }
    }).finally(() => {
      if (active) setProfileLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, profileRetry]);

  useEffect(() => {
    const clearExpiredSession = () => {
      clearDashboardStatsCache();
      setAccessToken(null);
      setDoctorProfile(null);
      setProfileLoading(true);
      setProfileMenuOpen(false);
      setActiveSection("dashboard");
      setLogoutError("");
    };
    window.addEventListener("gbk-session-expired", clearExpiredSession);
    return () => window.removeEventListener("gbk-session-expired", clearExpiredSession);
  }, []);

  useEffect(() => {
    const protectBackNavigation = (event: PageTransitionEvent) => {
      if (!event.persisted || hasAccessToken()) return;
      clearDashboardStatsCache();
      setAccessToken(null);
      setDoctorProfile(null);
      setProfileLoading(true);
      setProfileMenuOpen(false);
      window.location.replace(wasLogoutConfirmed() ? "/" : "/login");
    };
    window.addEventListener("pageshow", protectBackNavigation);
    return () => window.removeEventListener("pageshow", protectBackNavigation);
  }, []);

  async function signOut() {
    if (signingOut || signOutPending.current) return;
    signOutPending.current = true;
    try {
    if (consultationLeaveGuard.current && !await consultationLeaveGuard.current(true)) return;
    setSigningOut(true);
    setProfileMenuOpen(false);
    setLogoutError("");
    try {
      await endSession();
      clearDashboardStatsCache();
      setAccessToken(null);
      setDoctorProfile(null);
      setProfileLoading(true);
      setProfileMenuOpen(false);
      setActiveSection("dashboard");
      window.location.replace("/");
    } catch (cause) {
      setSigningOut(false);
      clearDashboardStatsCache();
      setAccessToken(null);
      setDoctorProfile(null);
      setProfileLoading(true);
      setProfileMenuOpen(false);
      setActiveSection("dashboard");
      setLogoutError(cause instanceof Error ? cause.message : "Doctor logout could not be confirmed. Your local session was cleared; the server session may still be active.");
    }
    } finally {
      signOutPending.current = false;
    }
  }

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsCompactViewport(media.matches);
    const mobileMedia = window.matchMedia("(max-width: 767px)");
    const updateMobile = () => setIsMobileViewport(mobileMedia.matches);
    media.addEventListener("change", update);
    mobileMedia.addEventListener("change", updateMobile);
    return () => { media.removeEventListener("change", update); mobileMedia.removeEventListener("change", updateMobile); };
  }, []);

  useEffect(() => {
    if (!isCompactViewport) localStorage.setItem("gbk-sidebar-collapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed, isCompactViewport]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) menuButtonRef.current?.focus();
  }, [mobileMenuOpen]);

  const pageInfo: Record<Section, { title: string; description: string }> = {
    dashboard: {
      title: "Overview",
      description: "Overview of your healthcare workspace",
    },
    records: {
      title: "Patient Records",
      description: "Search and manage registered patient information",
    },
    "follow-ups": {
      title: "Follow-ups",
      description: "Schedule and manage patient follow-up appointments",
    },
    "todays-visits": {
      title: "Consultations",
      description: "Visits recorded for today",
    },
    "consultation-queue": {
      title: "Consultations",
      description: "Assigned outpatient encounters ready for consultation",
    },
    settings: {
      title: "Account Settings",
      description: "Personalize your healthcare workspace",
    },
  };
  useEffect(() => {
    if (doctorProfile && accessToken && ["/login", "/doctor/login"].includes(window.location.pathname)) {
      window.history.replaceState(window.history.state, "", "/dashboard");
    }
  }, [doctorProfile, accessToken]);

  if (!authInitialized) {
    return <main className="doctor-login-page" aria-busy="true" aria-live="polite"><div style={{ gridColumn: "1 / -1", display: "grid", placeItems: "center" }}>Restoring secure session…</div></main>;
  }
  if (authError) {
    return (
      <main className="doctor-login-page" aria-live="polite">
        <div style={{ gridColumn: "1 / -1", display: "grid", placeContent: "center", justifyItems: "center", gap: 12 }}>
          <p role="alert">Could not verify your session. Check your connection and try again.</p>
          <button type="button" onClick={() => { setAuthInitialized(false); setAuthError(false); setAuthRetry((retry) => retry + 1); }}>Retry</button>
        </div>
      </main>
    );
  }

  if (!accessToken) {
    return (
      <DoctorLogin
        logoutError={logoutError}
        onLogin={(token) => {
          clearDashboardStatsCache();
          setLogoutError("");
          setDoctorProfile(null);
          setProfileLoading(true);
          setAccessToken(token);
        }}
      />
    );
  }

  if (profileLoading) {
    return <main className="doctor-login-page" aria-busy="true" aria-live="polite"><div className="doctor-identity-status">Verifying Doctor identity…</div></main>;
  }

  if (!doctorProfile) {
    return (
      <main className="doctor-login-page" aria-live="polite">
        <div className="doctor-identity-status">
          <p role="alert">Your Doctor identity could not be verified. No profile information is being shown.</p>
          <div className="doctor-identity-actions">
            <button type="button" onClick={() => { setProfileLoading(true); setProfileRetry((retry) => retry + 1); }}>Retry verification</button>
            <button type="button" className="doctor-identity-signout" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</button>
          </div>
        </div>
        {signingOut && <div className="portal-logout-pending" role="status" aria-live="polite"><span className="portal-logout-spinner" aria-hidden="true" />Signing out securely…</div>}
      </main>
    );
  }

  const currentPage = pageInfo[activeSection];

  return (
    <div className={`app-shell${sidebarCollapsed ? " sidebar-collapsed" : ""}`} data-theme={accentTheme}>
      {signingOut && <div className="portal-logout-pending" role="status" aria-live="polite"><span className="portal-logout-spinner" aria-hidden="true" />Signing out securely…</div>}
      {mobileMenuOpen && <button type="button" className="mobile-drawer-backdrop" aria-label="Close navigation menu" onClick={() => setMobileMenuOpen(false)} />}
      <Navbar activeSection={activeSection} onNavigate={(section) => { setOverviewQueueTarget(null); setFollowUpsToday(false); setActivityTarget(null); setActiveSection(section); }} isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} collapsed={sidebarCollapsed} onToggleCollapsed={() => setSidebarCollapsed((collapsed) => !collapsed)} isMobile={isMobileViewport} />

      <div className="app-main">
        <header className="top-header">
          <button ref={menuButtonRef} type="button" className="mobile-menu-button" aria-label="Open navigation menu" aria-controls="primary-navigation" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="top-header-title">
            <span className="header-overline">GBK HEALTHCARE</span>
            {activeSection !== "records" && <h1>{currentPage.title}</h1>}
          </div>

          <div className="header-actions">
            <span className="system-status">
              <span className="status-dot" />
              Workspace active
            </span>

            <button
              type="button"
              className="header-icon-button"
              aria-label="Notifications"
              title="Notifications"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
              </svg>
            </button>

            <div className="profile-menu-root" ref={profileMenuRef}>
              <button
                type="button"
                className="profile-chip"
                aria-label={`Doctor profile menu for ${doctorProfile.fullName}${profileMenuOpen ? ", expanded" : ", collapsed"}`}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                <span className="profile-copy">
                  <strong>{doctorProfile.fullName}</strong>
                  <small>{doctorProfile.email}</small>
                </span>
                <span className="profile-photo-wrap">
                  <span className="profile-avatar profile-avatar-initials" aria-label={`${doctorProfile.fullName} initials`}>
                    {doctorInitials(doctorProfile.fullName)}
                  </span>
                  <span className="profile-online-dot" aria-label="Online" />
                </span>
              </button>
              {profileMenuOpen && (
                <div className="profile-dropdown" role="menu" aria-label="Doctor account">
                  <div className="profile-dropdown-heading">
                    <strong>{doctorProfile.fullName}</strong>
                    <span>Doctor account</span>
                    <small>{doctorProfile.email}</small>
                  </div>
                  <button type="button" role="menuitem" className="profile-menu-item" disabled title="Doctor profile screen is not available">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
                    <span>View Profile</span>
                    <small>Unavailable</small>
                  </button>
                  <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setProfileMenuOpen(false); setActiveSection("settings"); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.4.8l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.4-.8l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.6l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.4-.8l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.4.8l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.6Z" transform="translate(-1 -1) scale(1.08)" /></svg>
                    <span>Account Settings</span>
                  </button>
                  <div className="profile-dropdown-divider" />
                  <a href="/" role="menuitem" className="profile-menu-item profile-menu-link" onClick={() => setProfileMenuOpen(false)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18" /></svg>
                    <span>Switch Portal</span>
                  </a>
                  <button
                    type="button"
                    role="menuitem"
                    className="profile-menu-item profile-menu-signout"
                    disabled={signingOut}
                    onClick={() => void signOut()}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></svg>
                    <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="page-content doctor-portal-content">
          {activeSection === "todays-visits" && (
            <nav className="workspace-section-nav doctor-consultation-nav" aria-label="Consultation views">
              <button type="button" aria-pressed={false} onClick={() => setActiveSection("consultation-queue")}>Assigned queue</button>
              <button type="button" aria-pressed={true}>Today's visits</button>
            </nav>
          )}
          <div hidden={activeSection !== "consultation-queue"}>
            <DoctorOpdWorkspace active={activeSection === "consultation-queue"} leaveGuard={consultationLeaveGuard}
              overviewTarget={overviewQueueTarget} onOverviewTargetHandled={() => setOverviewQueueTarget(null)}
              onOpenTodaysVisits={() => setActiveSection("todays-visits")}
              onOpenVisit={(id) => {
                setActivityTarget({ type: "visit", id });
                setActiveSection("records");
              }} />
          </div>
          {activeSection === "dashboard" ? (
            <Dashboard onNavigate={(section) => { setActivityTarget(null); setFollowUpsToday(section === "follow-ups"); setActiveSection(section); }}
              onQueueNavigate={(target) => { setOverviewQueueTarget(target); setActiveSection("consultation-queue"); }}
              doctorName={doctorProfile.fullName} accessToken={accessToken} doctorEmail={doctorProfile.email} onActivityNavigate={(activity) => {
              const validId = Number.isSafeInteger(activity.entityId) && activity.entityId > 0;
              const patient = activity.actionType === "PATIENT_REGISTERED" && activity.entityType === "PATIENT";
              const visit = activity.actionType === "VISIT_RECORDED" && activity.entityType === "VISIT";
              const followUp = activity.actionType.startsWith("FOLLOW_UP_") && activity.entityType === "FOLLOW_UP";
              if (!validId || !(patient || visit || followUp)) return;
              const type = patient ? "patient" : visit ? "visit" : "follow-up";
              const section = followUp ? "follow-ups" : "records";
              const url = new URL(window.location.href);
              url.search = "";
              url.searchParams.set("section", section);
              url.searchParams.set(followUp ? "followUpId" : patient ? "patientId" : "visitId", String(activity.entityId));
              window.history.pushState({}, "", url);
              setFollowUpsToday(false);
              setActivityTarget({ type, id: activity.entityId });
              setActiveSection(section);
            }} />
          ) : activeSection === "records" ? (
            <PatientRecords accessToken={accessToken} doctorId={doctorProfile.doctorId} initialPatientId={activityTarget?.type === "patient" ? activityTarget.id : undefined} initialVisitId={activityTarget?.type === "visit" ? activityTarget.id : undefined} />
          ) : activeSection === "follow-ups" ? (
            <FollowUpManagement onOpenPatientHistory={(id) => {
              if (!Number.isSafeInteger(id) || id <= 0) return;
              const url = new URL(window.location.href);
              url.search = "";
              url.searchParams.set("section", "records");
              url.searchParams.set("visitId", String(id));
              window.history.pushState({}, "", url);
              setActivityTarget({ type: "visit", id });
              setActiveSection("records");
            }} initialToday={followUpsToday} accessToken={accessToken} doctorId={doctorProfile.doctorId} initialFollowUpId={activityTarget?.type === "follow-up" ? activityTarget.id : undefined} />
          ) : activeSection === "todays-visits" ? (
            <TodaysVisits accessToken={accessToken} doctorId={doctorProfile.doctorId} />
          ) : activeSection === "consultation-queue" ? (
            null
          ) : (
            <AppearanceSettings selectedTheme={accentTheme} onSelectTheme={(theme) => { setAccentTheme(theme); setActiveSection("dashboard"); }} onClose={() => setActiveSection("dashboard")} />
          )}
        </main>

        <footer className="app-footer">
          <span>GBK HealthCare</span>
          <span>Patient Management System</span>
        </footer>
      </div>
    </div>
  );
}

type DashboardProps = {
  doctorName: string;
  onQueueNavigate: (target: OverviewQueueTarget) => void;
  onNavigate: (section: Section) => void;
  accessToken: string;
  doctorEmail: string;
  onActivityNavigate: (activity: DashboardActivity) => void;
};

function StatIcon({ name }: { name: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...common}>
      {name === "clock" && <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>}
      {name === "pulse" && <path d="M2 12h5l3-7 4 14 3-7h5"/>}
      {name === "pause" && <><circle cx="12" cy="12" r="9"/><path d="M10 8v8M14 8v8"/></>}
      {name === "refresh" && <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3"/></>}
      {name === "users" && (
        <>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20v-1.5a6.5 6.5 0 0 1 13 0V20M16 5a3.5 3.5 0 0 1 0 7M18 15a5.5 5.5 0 0 1 3.5 5" />
        </>
      )}

      {name === "calendar" && (
        <>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h7" />
        </>
      )}

      {name === "doctor" && (
        <>
          <circle cx="12" cy="7" r="4" />
          <path d="M4 21v-2a8 8 0 0 1 16 0v2M9 14l3 3 3-3M12 17v4" />
        </>
      )}

      {name === "clipboard" && (
        <>
          <rect x="5" y="4" width="14" height="17" rx="2" />
          <path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3" />
        </>
      )}

      {name === "folder" && (
        <path d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18" />
      )}

      {name === "notes" && (
        <>
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M9 8h6M9 12h6M9 16h4" />
        </>
      )}
    </svg>
  );
}

function Dashboard({ onNavigate, onQueueNavigate, doctorName, accessToken, doctorEmail, onActivityNavigate }: DashboardProps) {
  const [request, setRequest] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; stats: DashboardStats }
  >({ status: "loading" });
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [showActivity, setShowActivity] = useState(false);
  const [dueToday, setDueToday] = useState<number | "unavailable" | null>(null);
  useEffect(() => scheduleEffect(signal => {
    setDueToday(null);
    void authenticatedFetch(`${API_BASE_URL}/api/follow-ups/upcoming`, { signal })
      .then(async response => {
        if (!response.ok) throw new Error("Follow-ups unavailable");
        const rows = await response.json() as { followUpDate: string }[];
        if (!Array.isArray(rows) || rows.some(row => typeof row?.followUpDate !== "string")) {
          throw new Error("Unexpected follow-up response");
        }
        const today = clinicCalendarDate();
        if (!signal.aborted) setDueToday(rows.filter(row => row.followUpDate === today).length);
      })
      .catch(() => { if (!signal.aborted) setDueToday("unavailable"); });
  }), [doctorEmail, refreshRevision]);

  const [queue, setQueue] = useState<DoctorOpdQueueItem[] | null>(null);
  const [queueError, setQueueError] = useState(false);
  const [queueRetry, setQueueRetry] = useState(0);

  useEffect(() => scheduleEffect(signal => {
    setQueue(null);
    setQueueError(false);
    void getDoctorOpdQueue(signal).then(items => {
      if (!Array.isArray(items)) throw new Error("Unexpected queue response");
      if (!signal.aborted) setQueue(items);
    }).catch(() => { if (!signal.aborted) setQueueError(true); });
  }), [doctorEmail, queueRetry, refreshRevision]);

  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const invalidate = () => setRetry((attempt) => attempt + 1);
    window.addEventListener("gbk-dashboard-stats-invalidated", invalidate);
    return () => window.removeEventListener("gbk-dashboard-stats-invalidated", invalidate);
  }, []);

  useEffect(() => scheduleEffect((signal) => {
    setRequest({ status: "loading" });

    authenticatedFetch(`${API_BASE_URL}/api/dashboard/stats`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Statistics unavailable (HTTP ${response.status}).`);
        return response.json() as Promise<DashboardStats>;
      })
      .then((data) => {
        if (signal.aborted) return;
        const fields: (keyof DashboardStats)[] = [
          "totalPatients", "todaysVisits", "availableDoctors",
          "pendingFollowUps", "registeredRecords", "clinicalNotes",
        ];
        if (!fields.every((field) => Number.isFinite(data[field]) && data[field] >= 0)) {
          throw new Error("The server returned invalid dashboard statistics.");
        }
        cacheDashboardStats(doctorEmail, data);
        setRequest({ status: "ready", stats: data });
      })
      .catch((requestError: unknown) => {
        if (signal.aborted) return;
        if (requestError instanceof DOMException && requestError.name === "AbortError") return;
        setRequest({
          status: "error",
          message: requestError instanceof Error ? requestError.message : "Unable to load dashboard statistics.",
        });
      });

  }), [accessToken, doctorEmail, retry, refreshRevision]);

  const waiting = queue?.filter(item => item.status === "WAITING") ?? [];
  const ongoing = queue?.filter(item => item.status === "IN_CONSULTATION" || item.status === "CLAIMED") ?? [];
  const held = queue?.filter(item => item.status === "ON_HOLD") ?? [];
  const emergencies = waiting.filter(item => item.emergencyPriority);
  const next = [...waiting].sort((x, y) => Number(y.emergencyPriority) - Number(x.emergencyPriority) || y.waitingSeconds - x.waitingSeconds);
  const ready = queue !== null && !queueError;
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now);
  const openPatient = (item: DoctorOpdQueueItem) => onQueueNavigate({ queueEntryId: item.queueEntryId, patientVisitId: item.patientVisitId, expectedStatus: item.status });
  const refreshAll = () => { clearDashboardStatsCache(); setRefreshRevision(value => value + 1); };
  const cards = [
    { label: "Waiting", value: waiting.length, filter: "WAITING", tone: "violet", icon: "clock" },
    { label: "In progress", value: ongoing.length, filter: "progress", tone: "blue", icon: "doctor" },
    { label: "Emergency waiting", value: emergencies.length, filter: "emergency", tone: "red", icon: "pulse" },
    { label: "On hold", value: held.length, filter: "ON_HOLD", tone: "amber", icon: "pause" },
  ];
  const patientRow = (item: DoctorOpdQueueItem, label: string) => (
    <button key={item.queueEntryId} type="button" className={`dcc-patient ${item.emergencyPriority ? "dcc-emergency" : ""}`} onClick={() => openPatient(item)}>
      <span className="dcc-avatar" aria-hidden="true">{doctorInitials(item.patientName)}</span>
      <span className="dcc-patient-copy"><strong>{item.patientName}</strong><small>Patient #{item.patientId} · Visit #{item.patientVisitId}</small><small>{item.emergencyPriority ? "Emergency · " : ""}{item.status === "CLAIMED" ? "Claimed" : item.status === "ON_HOLD" ? "On hold" : item.status === "WAITING" ? "Waiting" : "In consultation"}</small></span>
      <span className="dcc-row-action">{label} <span aria-hidden="true">›</span></span>
    </button>
  );
  return (
    <div className="dcc" aria-label="Doctor daily workspace">
      <section className="dcc-hero">
        <div><p className="dcc-date">{date} · IST</p><h2>{greeting}, {doctorName}</h2><p>Your clinical workspace. Everything you need to get started.</p></div>
        <div className="dcc-hero-actions"><button type="button" className="dcc-refresh" onClick={refreshAll}><StatIcon name="refresh" /> Refresh</button><button type="button" className="dcc-primary" onClick={() => onQueueNavigate({ filter: "active" })}>Consultation queue <span aria-hidden="true">→</span></button></div>
      </section>
      {queueError && <div className="dcc-alert" role="alert">Unable to load your assigned queue. <button type="button" onClick={() => setQueueRetry(value => value + 1)}>Retry</button></div>}
      {!queueError && queue === null && <p className="dcc-state" role="status">Loading your clinical workload…</p>}
      <section className="dcc-metrics" aria-label="Consultation status">
        {cards.map(card => <button type="button" key={card.filter} className={`dcc-metric dcc-${card.tone}`} onClick={() => onQueueNavigate({ filter: card.filter })}>
          <span className="dcc-icon"><StatIcon name={card.icon} /></span><span><strong>{ready ? card.value : "—"}</strong><small>{card.label}</small></span><span className="dcc-chevron" aria-hidden="true">›</span>
        </button>)}
      </section>
      {ready && emergencies.length > 0 && <button type="button" className="dcc-alert dcc-alert-emergency" onClick={() => onQueueNavigate({ filter: "emergency" })}><StatIcon name="pulse" /><strong>{emergencies.length} emergency {emergencies.length === 1 ? "patient" : "patients"} waiting</strong><span>Review now →</span></button>}
      <div className="dcc-work">
        <section className="dcc-panel"><header><span className="dcc-icon"><StatIcon name="doctor" /></span><div><h3>Continue consultation</h3><p>Pick up your unfinished clinical work</p></div></header>
          {!ready ? <p className="dcc-state">{queueError ? "Queue unavailable." : "Loading…"}</p> : ongoing.length + held.length === 0 ? <div className="dcc-empty"><strong>No unfinished consultations</strong><p>Choose a waiting patient to begin.</p><button type="button" onClick={() => onQueueNavigate({ filter: "WAITING" })}>View waiting patients →</button></div> : <>{[...ongoing, ...held].slice(0, 2).map(item => patientRow(item, item.status === "ON_HOLD" ? "Open on hold" : item.status === "CLAIMED" ? "Continue" : "Resume"))}{ongoing.length + held.length > 2 && <button className="dcc-link" type="button" onClick={() => onQueueNavigate({ filter: "unfinished" })}>View all unfinished ({ongoing.length + held.length}) →</button>}</>}
        </section>
        <section className="dcc-panel"><header><span className="dcc-icon"><StatIcon name="users" /></span><div><h3>Up next</h3><p>Emergency first, then longest waiting</p></div><button className="dcc-link" type="button" onClick={() => onQueueNavigate({ filter: "WAITING" })}>View queue →</button></header>
          {!ready ? <p className="dcc-state">{queueError ? "Queue unavailable." : "Loading…"}</p> : next.length === 0 ? <div className="dcc-empty"><strong>No patients waiting</strong><p>You are all caught up with the waiting queue.</p></div> : next.slice(0, 3).map(item => patientRow(item, "Start"))}
        </section>
      </div>
      <section className="dcc-shortcuts" aria-label="Clinical shortcuts">
        <button type="button" className="dcc-shortcut" onClick={() => onNavigate("follow-ups")}><span className="dcc-icon"><StatIcon name="calendar" /></span><span><strong>{typeof dueToday === "number" ? dueToday : "—"}</strong><small>Follow-ups today</small>{dueToday === "unavailable" && <small>Unavailable</small>}</span><span className="dcc-link">Review →</span></button>
        <button type="button" className="dcc-shortcut" onClick={() => onNavigate("todays-visits")}><span className="dcc-icon dcc-green"><StatIcon name="clipboard" /></span><span><strong>{request.status === "ready" ? request.stats.todaysVisits : "—"}</strong><small>Today's visits</small>{request.status === "error" && <small>Unavailable</small>}</span><span className="dcc-link">View →</span></button>
        <button type="button" className="dcc-shortcut" onClick={() => onNavigate("records")}><span className="dcc-icon"><StatIcon name="folder" /></span><span><strong className="dcc-shortcut-title">Patient records</strong><small>History and prescriptions</small></span><span className="dcc-link">Open →</span></button>
      </section>
      {(request.status === "error" || dueToday === "unavailable") && <p className="dcc-state" role="alert">Some statistics are unavailable. <button type="button" onClick={refreshAll}>Refresh</button></p>}
      <details className="dcc-activity" onToggle={event => setShowActivity(event.currentTarget.open)}><summary>Recent doctor activity <span>Optional history</span></summary>{showActivity && <RecentDoctorActivity accessToken={accessToken} doctorEmail={doctorEmail} onActivityNavigate={onActivityNavigate} />}</details>
    </div>
  );
}

function RecentDoctorActivity({ accessToken, doctorEmail, onActivityNavigate }: { accessToken: string; doctorEmail: string; onActivityNavigate: (activity: DashboardActivity) => void }) {
  const [activities, setActivities] = useState<DashboardActivity[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;

    requestRecentActivity(doctorEmail, accessToken)
      .then((data) => {
        if (!active) return;
        setActivities(data);
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("error");
      });

    return () => { active = false; };
  }, [accessToken, doctorEmail]);

  return (
    <section className="dashboard-panel activity-panel" aria-labelledby="doctor-activity-title">
      <div className="panel-heading">
        <div>
          <h2 id="doctor-activity-title">Recent Doctor Activity</h2>
          <p>Your latest recorded actions</p>
        </div>
      </div>

      {status === "loading" && <p className="dashboard-activity-state" role="status">Loading recent activity…</p>}
      {status === "error" && <p className="dashboard-activity-state" role="alert">Recent activity is unavailable right now.</p>}
      {status === "ready" && activities.length === 0 && (
        <p className="dashboard-activity-state">No doctor activity has been recorded yet.</p>
      )}
      {status === "ready" && activities.length > 0 && (
        <div className="activity-list">
          {activities.map((activity) => {
              const supported = Number.isSafeInteger(activity.entityId) && activity.entityId > 0 && (
                (activity.actionType === "PATIENT_REGISTERED" && activity.entityType === "PATIENT") ||
                (activity.actionType === "VISIT_RECORDED" && activity.entityType === "VISIT") ||
                (activity.actionType.startsWith("FOLLOW_UP_") && activity.entityType === "FOLLOW_UP")
              );
              const contents = <>
              <span className={`activity-symbol ${activity.actionType === "FOLLOW_UP_CANCELLED" ? "blue" : "violet"}`} aria-hidden="true">
                {activityIcons[activity.actionType]}
              </span>
              <span className="activity-copy">
                <strong>{activityLabels[activity.actionType]}</strong>
                <small>
                  {activity.entityType === "PATIENT" ? "Patient" : activity.entityType === "VISIT" ? "Visit" : "Follow-up"} #{activity.entityId}
                </small>
              </span>
              <time className="activity-time" dateTime={activity.occurredAt}>
                {new Intl.DateTimeFormat("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Kolkata",
                }).format(new Date(activity.occurredAt))}
              </time>
              {supported && <span className="activity-navigation-arrow" aria-hidden="true">›</span>}
              </>;
              return supported ? <button type="button" className="activity-row activity-row-clickable" key={activity.id} onClick={() => onActivityNavigate(activity)} aria-label={`Open ${activity.entityType.toLowerCase()} ${activity.entityId}: ${activityLabels[activity.actionType]}`}>{contents}</button> : <div className="activity-row" key={activity.id}>{contents}</div>;
          })}
        </div>
      )}
    </section>
  );
}

export default App;
