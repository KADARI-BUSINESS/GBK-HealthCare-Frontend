import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { StaffProfile } from "../../auth/staffSession";
import StaffAppearance from "./StaffAppearance";
import StaffOverview from "./StaffOverview";
import ReceptionWorkspace from "./ReceptionWorkspace";
import BillingWorkspace from "./BillingWorkspace";
import OpdQueueWorkspace from "./OpdQueueWorkspace";
import { isReceptionTask, resolveStaffTask, staffTasks, staffTaskUrl, type StaffTask } from "./staffTasks";
import { useAppDialogs } from "../common/AppDialogContext";
import type { ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";

const sidebarQuery = "(max-width: 900px)";
function subscribeToSidebarSize(notify: () => void) {
  const media = window.matchMedia(sidebarQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
function hasMobileSidebar() { return window.matchMedia(sidebarQuery).matches; }

function StaffIcon({ path }: { path: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

function taskFromLocation() { return new URLSearchParams(window.location.search).get("task"); }

export default function StaffShell({ profile, error, signingOut, onSignOut }: {
  profile: StaffProfile;
  error: string;
  signingOut: boolean;
  onSignOut: () => Promise<void>;
}) {
  const [requested, setRequested] = useState(taskFromLocation);
  const [targetVisitId, setTargetVisitId] = useState<number>();
  const [fromOverview, setFromOverview] = useState(false);
  const [startIntakeOnOpen, setStartIntakeOnOpen] = useState(false);
  const task = resolveStaffTask(requested, profile.roles);
  if (requested && requested !== task) {
    setRequested(null);
    setTargetVisitId(undefined);
    setFromOverview(false);
    setStartIntakeOnOpen(false);
  }
  const available = staffTasks.filter(({ role }) => role === null || profile.roles.includes(role));
  const active = available.find(({ id }) => id === task) ?? staffTasks[0];
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const mobile = useSyncExternalStore(subscribeToSidebarSize, hasMobileSidebar);
  const overlay = mobile && menuOpen;
  const dialogs = useAppDialogs();
  const historyIndex = useRef<number>(window.history.state?.staffTaskIndex ?? 0);
  const restoringIndex = useRef<number | null>(null);
  const navigationPending = useRef(false);
  const signOutPending = useRef(false);
  // Keep the visit identifier in memory. The URL and browser history state contain only task navigation.
  const encounterTargets = useRef(new Map<number, { visitId: number; fromOverview: boolean }>());
  const receptionGuard = useRef<ClinicalLeaveGuard["current"]>(null);
  const billingGuard = useRef<ClinicalLeaveGuard["current"]>(null);
  const nursingGuard = useRef<ClinicalLeaveGuard["current"]>(null);
  const navigation = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);
  const hasReception = profile.roles.includes("RECEPTION");
  const openNewPatient = useRef<((trigger: HTMLElement) => void) | null>(null);
  const [checkInRevision, setCheckInRevision] = useState(0);
  const onCheckInConfirmed = useCallback(() => setCheckInRevision((value) => value + 1), []);
  const initials = profile.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  const canLeave = useCallback(async (leavingPage = false) => {
    if (signingOut || dialogs.isOpen) return false;
    for (const guard of [receptionGuard.current, nursingGuard.current, billingGuard.current]) {
      if (guard && !await guard(leavingPage)) return false;
    }
    return true;
  }, [dialogs.isOpen, signingOut]);
  const requestLeave = useCallback(async (leavingPage = false) => {
    if (navigationPending.current) return false;
    navigationPending.current = true;
    try {
      return await canLeave(leavingPage);
    } finally {
      navigationPending.current = false;
    }
  }, [canLeave]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const currentTask = taskFromLocation();
    if (url.pathname === "/staff/login" || (currentTask && currentTask !== task)) {
      window.history.replaceState({ ...window.history.state, staffTaskIndex: historyIndex.current }, "", staffTaskUrl(task));
    } else if (window.history.state?.staffTaskIndex === undefined) {
      window.history.replaceState({ ...window.history.state, staffTaskIndex: historyIndex.current }, "");
    }
  }, [requested, task]);

  useEffect(() => {
    async function onPopState(event: PopStateEvent) {
      const index: number | undefined = event.state?.staffTaskIndex;
      if (restoringIndex.current !== null && index === restoringIndex.current) {
        restoringIndex.current = null;
        return;
      }
      const nextRequest = taskFromLocation();
      const next = resolveStaffTask(nextRequest, profile.roles);
      const target = (next === "opd-queue" || next === "billing") && index !== undefined
        ? encounterTargets.current.get(index)
        : undefined;
      const nextVisitId = target?.visitId;
      const changesWorkspace = next !== task || nextVisitId !== targetVisitId;
      if (changesWorkspace && !(await requestLeave())) {
        if (index !== undefined && index !== historyIndex.current) {
          restoringIndex.current = historyIndex.current;
          window.history.go(historyIndex.current - index);
        } else {
          window.history.replaceState({ ...window.history.state, staffTaskIndex: historyIndex.current }, "", staffTaskUrl(task));
        }
        return;
      }
      historyIndex.current = index ?? historyIndex.current;
      focusTitle.current = changesWorkspace;
      setMenuOpen(false);
      setRequested(nextRequest);
      setTargetVisitId(nextVisitId);
      setFromOverview(target?.fromOverview ?? false);
      setStartIntakeOnOpen(false);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [profile.roles, requestLeave, task, targetVisitId]);

  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    title.current?.focus();
  }, [task, targetVisitId]);

  useEffect(() => {
    if (!overlay) return;
    navigation.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      toggle.current?.focus();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [overlay]);

  async function openTask(event: MouseEvent<HTMLElement>, next: StaffTask, visitId?: number, startIntake = false) {
    if (event.currentTarget.tagName === "A" && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    return navigateTask(next, visitId, startIntake);
  }

  async function navigateTask(next: StaffTask, visitId?: number, startIntake = false) {
    const nextVisitId = (next === "opd-queue" || next === "billing") && typeof visitId === "number" && Number.isSafeInteger(visitId) && visitId > 0 ? visitId : undefined;
    const changesWorkspace = next !== task || nextVisitId !== targetVisitId;
    if (resolveStaffTask(next, profile.roles) !== next || restoringIndex.current !== null
      || (changesWorkspace && !(await requestLeave()))) return;
    setMenuOpen(false);
    if (!changesWorkspace) {
      if (overlay) toggle.current?.focus();
      return;
    }
    const originatedHere = task === "overview" && nextVisitId !== undefined;
    historyIndex.current += 1;
    for (const index of encounterTargets.current.keys()) {
      if (index >= historyIndex.current) encounterTargets.current.delete(index);
    }
    if (nextVisitId !== undefined) encounterTargets.current.set(historyIndex.current, { visitId: nextVisitId, fromOverview: originatedHere });
    window.history.pushState({ ...window.history.state, staffTaskIndex: historyIndex.current }, "", staffTaskUrl(next));
    focusTitle.current = true;
    setRequested(next);
    setTargetVisitId(nextVisitId);
    setFromOverview(originatedHere);
    // Only a fresh explicit Overview intake action authorizes starting a verified waiting claim.
    setStartIntakeOnOpen(originatedHere && next === "opd-queue" && startIntake);
  }

  // Called only after the child has completed its own close/leave checks or a verified handoff.
  // Use replaceState so a Back action does not reopen a just-completed encounter.
  const returnToOverview = useCallback(() => {
    if (!fromOverview || targetVisitId === undefined || (task !== "billing" && task !== "opd-queue")) return;
    encounterTargets.current.delete(historyIndex.current);
    window.history.replaceState({ ...window.history.state, staffTaskIndex: historyIndex.current }, "", staffTaskUrl("overview"));
    focusTitle.current = true;
    setMenuOpen(false);
    setRequested("overview");
    setTargetVisitId(undefined);
    setFromOverview(false);
    setStartIntakeOnOpen(false);
  }, [fromOverview, targetVisitId, task, setMenuOpen]);

  async function openPortalSelection() {
    if (await requestLeave(true)) window.location.assign("/");
  }

  async function signOutAfterGuard() {
    if (signingOut || signOutPending.current) return;
    signOutPending.current = true;
    try {
      if (await requestLeave(true)) await onSignOut();
    } finally {
      signOutPending.current = false;
    }
  }

  function handlePortalSwitch(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void openPortalSelection();
  }

  function taskLink(item: typeof staffTasks[number]) {
    return <a key={item.id} href={staffTaskUrl(item.id).href} onClick={(event) => openTask(event, item.id)}
      aria-current={item.id === task ? "page" : undefined} aria-label={item.label} title={collapsed && !mobile ? item.label : undefined}>
      <StaffIcon path={item.icon} /><span>{item.label}</span>
    </a>;
  }

  return (
    <div className="staff-shell staff-shell--clinical staff-task-shell" data-collapsed={!mobile && collapsed} data-menu-open={overlay}>
      <aside className="staff-task-sidebar" id="staff-task-sidebar" aria-label="Clinic workspace">
        <div className="staff-task-brand">
          <span className="staff-task-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
              <path d="M13 5h6v8h8v6h-8v8h-6v-8H5v-6h8V5Z" fill="currentColor" />
              <circle cx="16" cy="16" r="14" stroke="currentColor" strokeOpacity=".24" />
            </svg>
          </span>
          <span><strong>GBK HealthCare</strong><small>Clinic Workspace</small></span>
        </div>
        <nav aria-label="Staff tasks" ref={navigation}>{available.map(taskLink)}</nav>
        <div className="staff-task-account">
          <div className="staff-task-identity">
            <span className="staff-task-avatar" aria-hidden="true">{initials}</span>
            <span><strong>{profile.fullName}</strong><small>{profile.email}</small></span>
          </div>
          <a href="/" aria-label="Switch portal" title={collapsed && !mobile ? "Switch portal" : undefined} onClick={handlePortalSwitch}>
            <StaffIcon path="M20 7H4m12-4 4 4-4 4M4 17h16M8 13l-4 4 4 4" /><span>Switch portal</span>
          </a>
          <button type="button" aria-label="Sign out" title={collapsed && !mobile ? "Sign out" : undefined}
            disabled={signingOut} onClick={() => { void signOutAfterGuard(); }}>
            <StaffIcon path="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-12 4 4-4 4m-6-4h10" /><span>Sign out</span>
          </button>
        </div>
      </aside>
      {overlay && <div className="staff-task-backdrop" aria-hidden="true" onClick={() => { setMenuOpen(false); toggle.current?.focus(); }} />}
      <main className="staff-task-main">
        {signingOut && <div className="portal-logout-pending" role="status"><span className="portal-logout-spinner" aria-hidden="true" />Signing out securely…</div>}
        <header className="staff-task-header">
          <button ref={toggle} type="button" className="staff-task-toggle" aria-controls="staff-task-sidebar"
            aria-expanded={mobile ? overlay : !collapsed} aria-label={mobile ? (overlay ? "Close navigation" : "Open navigation") : (collapsed ? "Expand sidebar" : "Collapse sidebar")}
            onClick={() => { if (mobile) setMenuOpen(!overlay); else setCollapsed(!collapsed); }}>
            <StaffIcon path={overlay ? "M6 6l12 12M18 6 6 18" : "M3 5h18v14H3zm6 0v14m4-9h5m-5 4h5"} />
          </button>
          <div className="staff-task-heading" inert={overlay}>
            <h1 ref={title} id="staff-task-title" tabIndex={-1}>{task === "overview" ? "Clinic Command Center" : active.label}</h1>
            {task === "opd-queue" && <p>Patient flow and clinical intake</p>}
          </div>
          {hasReception && <button type="button" className="staff-global-new-patient"
            aria-haspopup="dialog" disabled={overlay || signingOut || dialogs.isOpen}
            onClick={(event) => openNewPatient.current?.(event.currentTarget)}>
            <StaffIcon path="M12 5v14M5 12h14" /><span>New patient</span>
          </button>}
          <div className="staff-task-header-account" inert={overlay}>
            <StaffAppearance name={profile.fullName} initials={initials} disabled={overlay || signingOut || dialogs.isOpen} />
          </div>
        </header>
        <div className="staff-task-content" inert={overlay}>
          {error && <p className="staff-inline-error" role="alert">{error}</p>}
          {hasReception && <ReceptionWorkspace staffId={profile.staffId} view={isReceptionTask(task) ? task : null}
            leaveGuardRef={receptionGuard} fallbackFocus={title}
            openNewPatientRef={openNewPatient} onCheckInConfirmed={onCheckInConfirmed}
            canOpenNursing={profile.roles.includes("NURSE")} canOpenBilling={profile.roles.includes("CHECKOUT")}
            onOpenExisting={(target) => { void navigateTask(target.task, target.visitId); }}
            onContinueToVitals={profile.roles.includes("NURSE") ? (event, visitId) => openTask(event, "opd-queue", visitId) : undefined} />}
          {task === "opd-queue" && <OpdQueueWorkspace key={targetVisitId ?? "queue"} roles={profile.roles} staffId={profile.staffId}
            leaveGuard={nursingGuard} targetVisitId={targetVisitId} onNavigate={openTask}
            checkInRevision={checkInRevision} startIntakeOnOpen={startIntakeOnOpen} onReturnToOverview={fromOverview ? returnToOverview : undefined} />}
          {task === "billing" && <BillingWorkspace key={targetVisitId ?? "queue"} staffId={profile.staffId} leaveGuardRef={billingGuard} targetVisitId={targetVisitId}
            onReturnToOverview={fromOverview ? returnToOverview : undefined} />}
          {task === "overview" && <StaffOverview key={profile.roles.slice().sort().join(",")} roles={profile.roles} onNavigate={openTask} checkInRevision={checkInRevision} />}
        </div>
      </main>
    </div>
  );
}
