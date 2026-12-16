import { useEffect, useRef, useState, type MouseEvent, type CSSProperties } from "react";
import type { StaffRole } from "../../auth/staffSession";
import { getCheckoutQueue } from "../../api/billing";
import { getNursingQueue } from "../../api/nursing";
import { getReceptionFollowUps } from "../../api/reception";
import { receptionClinicDate } from "./receptionFollowUpRules";
import { formatQueueElapsed } from "./queueTime";
import { getStaffOpdOverview, StaffOpdApiError, type StaffOpdOverview, type StaffOpdItem } from "../../api/staffOpd";
import { readStaffOpdOverview } from "./staffOverviewData";
import {
  countOverviewFollowUps, mergeOverviewFlow, OVERVIEW_FRESH_MS,
  readCheckoutFlow, readFollowUpAppointments, readNursingFlow, type FlowStage, type FlowVisit,
} from "./staffOverviewData";
import { staffTaskUrl, type StaffTask } from "./staffTasks";
import "./StaffOverview.css";

const clinicDateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const refreshedAtFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit",
});

const metrics = [
  { label: "Today's visits", detail: "Registered today", icon: "M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 10h6" },
  { label: "Waiting", detail: "Awaiting doctor today", icon: "M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z" },
  { label: "With doctor", detail: "With doctor today", icon: "M4 4v5a4 4 0 0 0 8 0V4M3 4h3m4 0h3M8 13v2a5 5 0 0 0 10 0v-2m2-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" },
  { label: "Completed", detail: "Checkout complete today", icon: "m8 12 3 3 5-6m6 3a10 10 0 0 1-20 0 10 10 0 0 1 20 0Z" },
];

const stageConfig: { id: FlowStage; label: string; color: string }[] = [
  { id: "intake", label: "Nursing", color: "#0f766b" },
  { id: "waiting", label: "Waiting", color: "#d97706" },
  { id: "consultation", label: "Consultation", color: "#6d28d9" },
  { id: "checkout", label: "Checkout", color: "#2563eb" },
];

type Source<T> =
  | { state: "restricted" | "loading" | "error" }
  | { state: "ready"; data: T; at: number }
  | { state: "stale"; at: number };

type LoadResult<T> = { revision: number; at: number | null; data: T | null };

function useOverviewSource<T>(
  allowed: boolean, load: (signal: AbortSignal) => Promise<T>, revision: number, now: number,
): Source<T> {
  const [result, setResult] = useState<LoadResult<T> | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    void load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ revision, at: Date.now(), data });
    }).catch(() => {
      if (!controller.signal.aborted) {
        setResult((previous) => ({ revision, at: previous?.at ?? null, data: null }));
      }
    });
    return () => controller.abort();
  }, [allowed, load, revision]);

  if (!allowed) return { state: "restricted" };
  if (!result || result.revision !== revision) return { state: "loading" };
  if (result.at === null) return { state: "error" };
  if (result.data === null || now - result.at >= OVERVIEW_FRESH_MS) return { state: "stale", at: result.at };
  return { state: "ready", data: result.data, at: result.at };
}

const loadIntake = (signal: AbortSignal) => getNursingQueue(signal).then(readNursingFlow);
const loadCheckout = (signal: AbortSignal) => getCheckoutQueue(signal).then(readCheckoutFlow);
const loadAppointments = (signal: AbortSignal) => getReceptionFollowUps(undefined, signal).then(readFollowUpAppointments);

function Icon({ path }: { path: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

function sourceMessage(source: Source<unknown>, empty: string) {
  switch (source.state) {
    case "loading": return "Loading data…";
    case "error": return "Could not load data. Refresh to retry.";
    case "stale": return `Information may be outdated. Last available at ${refreshedAtFormat.format(source.at)} IST.`;
    case "ready": return empty;
    case "restricted": return "Access required.";
  }
}

export default function StaffOverview({ roles, onNavigate, checkInRevision = 0 }: {
  checkInRevision?: number;
  roles: readonly StaffRole[];
  onNavigate: (event: MouseEvent<HTMLElement>, task: StaffTask, visitId?: number, startIntake?: boolean) => void;
}) {
  const [previousOnly, setPreviousOnly] = useState(false);
  const [statusVisitId, setStatusVisitId] = useState<number | null>(null);
  const statusDialog = useRef<HTMLDialogElement>(null);
  const [tableSearch, setTableSearch] = useState("");
  const [tableStage, setTableStage] = useState<FlowStage | "all">("all");
  const [tableScope, setTableScope] = useState<"all" | "today" | "emergency">("all");
  const [tableSort, setTableSort] = useState<"queue" | "name">("queue");
  const [tablePage, setTablePage] = useState(1);
  const [tableSize, setTableSize] = useState(10);
  const [view, setView] = useState<"board" | "table">("board");
  const [localRevision, setRevision] = useState(0);
  const revision = localRevision + checkInRevision;
  const [now, setNow] = useState(() => Date.now());
  const [unified, setUnified] = useState<
    | { state: "loading" }
    | { state: "ready"; data: StaffOpdOverview; at: number }
    | { state: "stale"; at: number }
    | { state: "error"; message: string }
    | { state: "restricted" }
  >({ state: "loading" });
  const unifiedRequest = useRef<AbortController | null>(null);
  const canCheckIn = roles.includes("RECEPTION");
  const hasCombinedScope = roles.includes("RECEPTION") && roles.includes("NURSE") && roles.includes("CHECKOUT");
  const intake = useOverviewSource(roles.includes("NURSE"), loadIntake, revision, now);
  const checkout = useOverviewSource(roles.includes("CHECKOUT"), loadCheckout, revision, now);
  const appointments = useOverviewSource(canCheckIn, loadAppointments, revision, now);
  const clinicDay = receptionClinicDate(new Date(now));

  useEffect(() => {
    if (!hasCombinedScope) {
      unifiedRequest.current?.abort();
      unifiedRequest.current = null;
      return;
    }
    unifiedRequest.current?.abort();
    const controller = new AbortController();
    unifiedRequest.current = controller;
    void getStaffOpdOverview(controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      const receivedAt = Date.now();
      setUnified({ state: "ready", data: readStaffOpdOverview(data), at: receivedAt });
      setNow(receivedAt);
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      setUnified({
        state: cause instanceof StaffOpdApiError && [401, 403].includes(cause.status)
          ? "restricted"
          : "error",
        ...(cause instanceof StaffOpdApiError && [401, 403].includes(cause.status)
          ? {}
          : { message: cause instanceof Error ? cause.message : "Could not load Staff OPD overview." }),
      } as typeof unified);
    }).finally(() => {
      if (unifiedRequest.current === controller) unifiedRequest.current = null;
    });
    return () => controller.abort();
  }, [hasCombinedScope, revision]);

  useEffect(() => {
    const updateClock = () => setNow(Date.now());
    const timer = window.setInterval(updateClock, 15_000);
    window.addEventListener("focus", updateClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateClock);
    };
  }, []);

  const partialVisits = mergeOverviewFlow(intake.state === "ready" ? intake.data : [], checkout.state === "ready" ? checkout.data : []);
  const intakeVisits = partialVisits.filter((visit) => visit.stage === "intake");
  const checkoutVisits = partialVisits.filter((visit) => visit.stage === "checkout");
  const sources = [intake, checkout, appointments].filter((source) => source.state !== "restricted");
  const partialLatest = Math.max(0, ...sources.map((source) => source.state === "ready" ? source.at : 0));
  const allReady = sources.every((source) => source.state === "ready");
  const refreshing = (hasCombinedScope && unified.state === "loading") || sources.some((source) => source.state === "loading");
  const unifiedItems = hasCombinedScope && unified.state === "ready" ? [
    ...unified.data.flow.intake,
    ...unified.data.flow.waiting,
    ...unified.data.flow.consultation,
    ...unified.data.flow.checkout,
  ] : [];
  const unifiedValues = hasCombinedScope && unified.state === "ready" && unified.data.snapshot.clinicDate === clinicDay
    ? [unified.data.summary.todaysVisits, unified.data.summary.waitingForDoctor,
      unified.data.summary.withDoctor, unified.data.summary.completedCheckout]
    : null;

  // Previous-day encounters: unified items with a visitDate different from the clinic date.
  const previousDayCount = hasCombinedScope && unified.state === "ready"
    ? unifiedItems.filter((item) => typeof item.visitDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(item.visitDate) && item.visitDate.slice(0, 10) < clinicDay).length
    : 0;

  const statusMatches = hasCombinedScope && unified.state === "ready" && statusVisitId !== null
    ? unifiedItems.filter(item => item.visitId === statusVisitId) : [];
  const statusVisit = statusMatches.length === 1 ? statusMatches[0] : null;

  useEffect(() => {
    const dialog = statusDialog.current;
    if (statusVisitId !== null && dialog && !dialog.open) dialog.showModal();
  }, [statusVisitId]);

  function refreshStatus() {
    setUnified({ state: "loading" });
    setRevision(value => value + 1);
  }

  function openStatus(visitId: number) {
    setStatusVisitId(visitId);
    refreshStatus();
  }

  function action(task: StaffTask, label: string, primary = false, visitId?: number) {
    if (visitId !== undefined) return <button type="button" className="staff-overview-action"
      onClick={(event) => onNavigate(event, task, visitId, task === "opd-queue" && label === "Start intake")}>{label}</button>;
    return <a className={primary ? "staff-overview-action is-primary" : "staff-overview-action"}
      href={staffTaskUrl(task).href} onClick={(event) => onNavigate(event, task, visitId)}>
      {primary && <Icon path="M12 5v14M5 12h14" />}{label}
    </a>;
  }

  function visitAction(visit: FlowVisit) {
    return action(visit.stage === "intake" ? "opd-queue" : "billing", visit.stage === "intake" ? (visit.status === "Waiting for nursing" ? "Start intake" : "Continue intake") : "Open billing", false, visit.visitId);
  }

  function unifiedVisitAction(visit: StaffOpdItem) {
    if (visit.action === "OPEN_OPD_QUEUE" && roles.includes("NURSE"))
      return action("opd-queue", visit.status === "Waiting for nursing" ? "Start intake" : "Continue intake", false, visit.visitId);
    if (visit.action === "OPEN_BILLING" && roles.includes("CHECKOUT"))
      return action("billing", "Open billing", false, visit.visitId);
    if (hasCombinedScope && (visit.stage === "waiting" || visit.stage === "consultation"))
      return <button type="button" className="staff-overview-action" onClick={() => openStatus(visit.visitId)}>
        {visit.stage === "waiting" ? "View visit" : "View status"}
      </button>;
    return null;
  }

  function statusMessage(stage: FlowStage) {
    if (stage === "waiting" || stage === "consultation") return "Not available with your current staff access.";
    const source = stage === "intake" ? intake : checkout;
    if (source.state === "restricted") return stage === "intake" ? "Requires Nursing access." : "Requires Checkout access.";
    if (stage === "intake" && intake.state === "ready" && intake.data.length > 0 && intakeVisits.length === 0) {
      return "Matching visits appear under Checkout.";
    }
    return sourceMessage(source, stage === "intake" ? "No active Nursing intake." : "No visits pending checkout.");
  }

  function isPreviousDay(visit: StaffOpdItem | FlowVisit): boolean {
    return "visitDate" in visit && typeof visit.visitDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(visit.visitDate) && visit.visitDate.slice(0, 10) < clinicDay;
  }

  function stageLabel(stage: FlowStage): string {
    const config = stageConfig.find((c) => c.id === stage);
    return config ? config.label : stage;
  }

  function renderVisitCard(visit: StaffOpdItem | FlowVisit) {
    const isPrevDay = isPreviousDay(visit);
    const actionEl = "patientName" in visit ? unifiedVisitAction(visit) : visitAction(visit);
    const doctor = "patientName" in visit ? visit.assignedDoctorName : visit.doctor;
    const visitDate = "visitDate" in visit && visit.visitDate ? ` · ${visit.visitDate}` : "";
    const emergency = "patientName" in visit ? visit.emergencyPriority : visit.stage === "intake" && visit.emergency;
    const elapsed = !("patientName" in visit) && visit.stage === "intake" ? visit.elapsed : null;
    const timestamp = "patientName" in visit
      ? visit.stage === "waiting" ? visit.waitingSourceTimestamp : visit.checkInTimestamp
      : null;
    const parsed = timestamp ? Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(timestamp) ? timestamp + "+05:30" : timestamp) : NaN;
    const seconds = Number.isFinite(parsed) && parsed <= now ? Math.floor((now - parsed) / 1000) : null;
    const timeLabel = visit.stage === "waiting" ? "Since waiting timestamp" : "Since check-in";

    return (
      <li key={visit.visitId} className={`staff-overview-patient-card${isPrevDay ? " staff-overview-patient-previous-day" : ""}`}>
        <div className="staff-overview-patient-name">
          <strong>{"patientName" in visit ? visit.patientName : visit.name}</strong>
        </div>
        <div className="staff-overview-patient-meta">
          <span className="staff-overview-patient-visit">Visit #{visit.visitId}{visitDate}{isPrevDay && <span className="staff-overview-previous-day-badge"> · Previous day</span>}</span>
          {doctor && <span className="staff-overview-patient-doctor">Doctor · {doctor}</span>}
        </div>
        <div className="staff-overview-patient-status">
          <span className="staff-overview-visit-status">
            {visit.status === "Nursing intake claimed" ? "Nursing in progress" : visit.status === "Pending checkout" ? "Awaiting checkout" : visit.status}
          </span>
          {seconds !== null && <small>{timeLabel} · {formatQueueElapsed(seconds)}</small>}
          {elapsed !== null && <small>Queue elapsed · {formatQueueElapsed(elapsed)}</small>}
          {emergency && <span className="staff-overview-emergency"><span aria-hidden="true">⚠ </span>Emergency priority</span>}
        </div>
        {actionEl}
      </li>
    );
  }

  function renderEmptyNote(stage: FlowStage) {
    if (hasCombinedScope) {
      switch (unified.state) {
        case "loading": return "Loading patient flow…";
        case "error": return "Could not load patient flow. Refresh to retry.";
        case "restricted": return "Patient flow access is unavailable.";
        case "stale": return "Information may be outdated. Refresh to retry.";
        case "ready": return previousOnly ? "No previous-day encounters in this stage." : "No active encounters in this stage.";
      }
    }
    return statusMessage(stage);
  }

  const current = hasCombinedScope
    ? unified.state === "ready" && now - unified.at < OVERVIEW_FRESH_MS
    : sources.length > 0 && allReady;


  // Table-only presentation: use the same authorized snapshot as the Board.
  const tableVisits: (StaffOpdItem | FlowVisit)[] = hasCombinedScope
    ? unifiedItems : [...intakeVisits, ...checkoutVisits];
  const tableRows = tableVisits.map(visit => {
    const full = "patientName" in visit;
    const name = full ? visit.patientName : visit.name;
    const doctor = full ? visit.assignedDoctorName : visit.doctor;
    const date = "visitDate" in visit && typeof visit.visitDate === "string" &&
      /^\d{4}-\d{2}-\d{2}/.test(visit.visitDate) ? visit.visitDate.slice(0, 10) : null;
    const emergency = full ? Boolean(visit.emergencyPriority) : visit.stage === "intake" && Boolean(visit.emergency);
    const timestamp = full ? (visit.stage === "waiting" ? visit.waitingSourceTimestamp : visit.checkInTimestamp) : null;
    // Do not infer claim or signing times from a check-in timestamp.
    const parsed = timestamp ? Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(timestamp) ? timestamp + "+05:30" : timestamp) : NaN;
    const elapsed = full ? (Number.isFinite(parsed) && parsed <= now ? Math.floor((now - parsed) / 1000) : null)
      : visit.stage === "intake" ? visit.elapsed : null;
    return { visit, name, doctor, date, emergency, elapsed,
      elapsedLabel: full ? visit.stage === "waiting" ? "Since waiting timestamp" : "Since check-in" : "Queue elapsed" };
  });
  const tableAvailable = hasCombinedScope ? unified.state === "ready" :
    intake.state === "ready" || checkout.state === "ready";
  const dateAvailable = hasCombinedScope || tableRows.some(row => row.date !== null);
  const tableCounts = {
    all: tableRows.length,
    today: tableRows.filter(row => row.date === clinicDay).length,
    previous: tableRows.filter(row => row.date !== null && row.date < clinicDay).length,
    emergency: tableRows.filter(row => row.emergency).length,
  };
  const query = tableSearch.trim().toLocaleLowerCase();
  const activeScope = previousOnly ? "previous" : tableScope;
  const filteredRows = tableRows.filter(row =>
    (activeScope === "all" || (activeScope === "today" && row.date === clinicDay) ||
      (activeScope === "previous" && row.date !== null && row.date < clinicDay) ||
      (activeScope === "emergency" && row.emergency)) &&
    (tableStage === "all" || row.visit.stage === tableStage) &&
    (!query || `${row.name} ${row.visit.visitId} #${row.visit.visitId} ${row.doctor ?? ""}`.toLocaleLowerCase().includes(query)));
  if (tableSort === "name") filteredRows.sort((a, b) => a.name.localeCompare(b.name));
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / tableSize));
  const visiblePage = Math.min(tablePage, pageCount);
  const visibleRows = filteredRows.slice((visiblePage - 1) * tableSize, visiblePage * tableSize);
  function chooseTableScope(scope: "all" | "today" | "previous" | "emergency") {
    setPreviousOnly(scope === "previous");
    setTableScope(scope === "previous" ? "all" : scope);
    setTablePage(1);
  }

  return <section className={`staff-overview${view === "table" ? " staff-overview-table-mode" : ""}`} aria-labelledby="staff-overview-title">
    <header className="staff-overview-header">
      <div className="staff-overview-header-info">
        <h2 id="staff-overview-title">Today’s clinic activity</h2>
        <time dateTime={clinicDay}>{clinicDateFormat.format(now)} · IST</time>
      </div>
      <div className="staff-overview-header-actions">
        {sources.length > 0 && <button className="staff-overview-action" type="button"
          onClick={() => { setNow(Date.now()); if (hasCombinedScope) setUnified({ state: "loading" }); setRevision((current) => current + 1); }}>
          <Icon path="M20 11a8 8 0 1 0-2 6m2-12v6h-6" /> Refresh
        </button>}
        {canCheckIn && action("check-in", "Check-in", true)}
      </div>
      <p className={`staff-overview-freshness ${current ? "is-current" : "is-unavailable"}`} role="status">
        {hasCombinedScope
          ? unified.state === "loading" ? "Refreshing clinic activity…"
            : unified.state === "ready"
              ? now - unified.at >= OVERVIEW_FRESH_MS
                ? `Information may be outdated · Last updated ${refreshedAtFormat.format(unified.at)} IST`
                : `Current · Updated ${refreshedAtFormat.format(unified.at)} IST`
              : unified.state === "restricted" ? "Unified overview access was revoked."
                : unified.state === "error" ? "Could not load clinic activity. Refresh to retry."
                  : "Current data unavailable. Refresh to retry."
          : sources.length === 0 ? "Ask your clinic administrator for Staff task access."
          : refreshing ? "Refreshing clinic activity…"
            : partialLatest ? `${allReady ? "Current" : "Some sources unavailable · Latest update"} ${refreshedAtFormat.format(partialLatest)} IST`
            : "Current data unavailable. Refresh to retry."}
      </p>

    </header>

    <div className="staff-overview-metrics" aria-label="Clinic metrics">
      {metrics.map(({ label, detail, icon }, index) => <article key={label} className="staff-overview-metric">
        <span className="staff-overview-metric-icon"><Icon path={icon} /></span>
        <h3>{label}</h3>
        <strong aria-label={unifiedValues ? String(unifiedValues[index]) : "Unavailable"}>
          {unifiedValues ? unifiedValues[index].toLocaleString("en-IN") : "—"}
        </strong>
        <p>{detail}</p>
      </article>)}
    </div>

    {hasCombinedScope && unified.state === "ready" && (previousDayCount > 0 || previousOnly) && (
      <div className="staff-overview-previous-day-banner">
        <span>{previousDayCount} pending {previousDayCount === 1 ? "encounter" : "encounters"} from previous days{unified.data.snapshot.pagination?.truncated ? " (shown in this snapshot)" : ""}</span>
        <button type="button" aria-pressed={previousOnly} onClick={() => { setPreviousOnly(value => !value); setTableScope("all"); setTablePage(1); }}>{previousOnly ? "Show all" : "Review →"}</button>
      </div>
    )}

    <section className="staff-overview-flow" aria-labelledby="staff-flow-title">
      <header className="staff-overview-flow-header">
        <div>
          <h3 id="staff-flow-title">Live patient flow</h3>
          <p>{hasCombinedScope ? (previousOnly ? "Showing previous-day pending encounters." : "Track patients across the clinic.") : "Authorized Nursing and Checkout queues."}</p>
        </div>
        <div className="staff-overview-switch" role="group" aria-label="Patient flow view">
          <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
        </div>
      </header>
      {view === "board" ? <div className="staff-overview-board">
        {stageConfig.map(({ id, label, color }) => {
          const allItems: StaffOpdItem[] | FlowVisit[] = hasCombinedScope && unified.state === "ready"
            ? unified.data.flow[id]
            : hasCombinedScope ? [] : id === "intake" ? intakeVisits : id === "checkout" ? checkoutVisits : [];
          const items = previousOnly && hasCombinedScope ? allItems.filter(isPreviousDay) : allItems;
          const countAvailable = hasCombinedScope ? unified.state === "ready" : id === "intake" ? intake.state === "ready" : id === "checkout" ? checkout.state === "ready" : false;
          return <section key={id} className="staff-overview-stage" data-stage={id} style={{ "--stage-color": color } as CSSProperties} aria-labelledby={`staff-stage-${id}`}>
            <div className="staff-overview-stage-header">
              <h4 id={`staff-stage-${id}`}>{label}</h4>
              <span className="staff-overview-stage-count">{countAvailable ? items.length : "—"}</span>
            </div>
            {items.length ? <ul>
              {items.map(renderVisitCard)}
            </ul> : <p className="staff-overview-stage-note">{renderEmptyNote(id)}</p>}
          </section>;
        })}
      </div> : <div className="signature-table">
        <div className="signature-toolbar">
          <label className="signature-search">
            <Icon path="m21 21-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
            <input aria-label="Search patient, visit ID or doctor" placeholder="Find a patient, visit ID or doctor…"
              value={tableSearch} onChange={event => { setTableSearch(event.target.value); setTablePage(1); }} />
            {tableSearch && <button type="button" aria-label="Clear search" onClick={() => { setTableSearch(""); setTablePage(1); }}>×</button>}
          </label>
          <label className="signature-select"><span>Stage</span><select value={tableStage}
            onChange={event => { setTableStage(event.target.value as FlowStage | "all"); setTablePage(1); }}>
            <option value="all">All stages</option>{stageConfig.map(stage => <option key={stage.id} value={stage.id}>{stage.label}</option>)}
          </select></label>
          <label className="signature-select"><span>Sort</span><select value={tableSort}
            onChange={event => { setTableSort(event.target.value as "queue" | "name"); setTablePage(1); }}>
            <option value="queue">Queue order</option><option value="name">Patient A–Z</option>
          </select></label>
        </div>
        <div className="signature-tabs" role="group" aria-label="Encounter filters">
          {([{ key: "all", label: "All patients" }, { key: "today", label: "Today" },
            { key: "previous", label: "Previous days" }, { key: "emergency", label: "Emergency" }] as const).map(tab =>
            <button type="button" key={tab.key} aria-pressed={activeScope === tab.key}
              disabled={(tab.key === "today" || tab.key === "previous") && !dateAvailable}
              onClick={() => chooseTableScope(tab.key)}>{tab.label}<span className="signature-tab-count" data-tone={tab.key}>{tableAvailable && (dateAvailable || !["today", "previous"].includes(tab.key)) ? tableCounts[tab.key] : "—"}</span></button>)}
          <span className="signature-result-count" role="status">{tableAvailable ? `${filteredRows.length} matching encounters` : "Data unavailable"}</span>
        </div>
        <div className="signature-frame">
          <div className="signature-scroll" tabIndex={0} role="region" aria-label="Patient flow table">
            <table className="signature-grid">
              <thead><tr><th scope="col">Patient details</th><th scope="col">Assigned doctor</th><th scope="col">Care stage</th><th scope="col">Elapsed time</th><th scope="col">Next action</th></tr></thead>
              <tbody>{visibleRows.map(row => <tr key={row.visit.visitId} data-emergency={row.emergency}>
                <th scope="row"><div className="signature-person">
                  <span className="signature-avatar" data-stage={row.visit.stage} aria-hidden="true">{row.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "?"}</span>
                  <div className="signature-identity"><strong>{row.name}</strong>
                    <span className="signature-secondary">Visit #{row.visit.visitId}{row.date ? ` · ${row.date === clinicDay ? "Today" : row.date}` : ""}</span>
                    {row.date && row.date < clinicDay && <span className="signature-previous">Previous-day visit</span>}
                    {row.emergency && <span className="signature-emergency"><span aria-hidden="true">⚠ </span>Emergency priority</span>}
                  </div></div></th>
                <td><span className="signature-doctor">{row.doctor || "—"}</span></td>
                <td><span className="signature-stage" data-stage={row.visit.stage}>{stageLabel(row.visit.stage)}</span>
                  <span className="signature-secondary">{row.visit.status === "Nursing intake claimed" ? "Nursing in progress" : row.visit.status === "Pending checkout" ? "Awaiting checkout" : row.visit.status}</span></td>
                <td><strong className="signature-elapsed">{row.elapsed !== null ? formatQueueElapsed(row.elapsed) : "—"}</strong>
                  {row.elapsed !== null && <span className="signature-secondary">{row.elapsedLabel}</span>}</td>
                <td>{"patientName" in row.visit ? unifiedVisitAction(row.visit) ?? <span className="signature-secondary">—</span> : visitAction(row.visit)}</td>
              </tr>)}
              {visibleRows.length === 0 && <tr><td colSpan={5} className="signature-empty">
                {tableAvailable ? "No encounters match the selected filters." : refreshing ? "Loading patient flow…" : "Patient flow unavailable. Refresh to retry."}
              </td></tr>}</tbody>
            </table>
          </div>
          <div className="signature-footer">
            <span>{filteredRows.length ? `Showing ${(visiblePage - 1) * tableSize + 1}–${Math.min(visiblePage * tableSize, filteredRows.length)} of ${filteredRows.length} encounters` : "No matching encounters"}</span>
            <div className="signature-pagination">
              <label>Rows <select value={tableSize} onChange={event => { setTableSize(Number(event.target.value)); setTablePage(1); }}>
                {[5, 10, 20, 50].map(size => <option key={size} value={size}>{size}</option>)}</select></label>
              <button type="button" aria-label="Previous page" disabled={visiblePage === 1} onClick={() => setTablePage(visiblePage - 1)}>‹</button>
              <span>Page {visiblePage} of {pageCount}</span>
              <button type="button" aria-label="Next page" disabled={visiblePage === pageCount} onClick={() => setTablePage(visiblePage + 1)}>›</button>
            </div>
          </div>
        </div>
        <p className="signature-scope">Showing authorized records in the available snapshot. Search and filters apply to these records only.
          {hasCombinedScope && unified.state === "ready" && unified.data.snapshot.pagination?.truncated ? " Snapshot is truncated; additional encounters may exist." : ""}
          {!hasCombinedScope ? " Some stages may be unavailable with your staff access." : ""}
        </p>
        {!hasCombinedScope && intakeVisits.length === 0 && <p className="staff-overview-table-note">Intake · {statusMessage("intake")}</p>}
        {!hasCombinedScope && checkoutVisits.length === 0 && <p className="staff-overview-table-note">Checkout · {statusMessage("checkout")}</p>}
      </div>}
    </section>

    {(canCheckIn || checkout.state !== "restricted") && <div className="staff-overview-summaries">
      {canCheckIn && <section className="staff-overview-summary" aria-labelledby="staff-followups-title">
        <h3 id="staff-followups-title">Follow-ups today</h3>
        <strong>{appointments.state === "ready" ? countOverviewFollowUps(appointments.data, clinicDay).toLocaleString("en-IN") : "—"}</strong>
        <p>{sourceMessage(appointments, "Scheduled for today · IST")}</p>
        {action("follow-ups", "Manage appointments")}
      </section>}
      {checkout.state !== "restricted" && <section className="staff-overview-summary" aria-labelledby="staff-checkout-title">
        <h3 id="staff-checkout-title">Awaiting checkout</h3>
        <strong>{hasCombinedScope
          ? unified.state === "ready" ? unified.data.flow.checkout.length.toLocaleString("en-IN") : "—"
          : checkout.state === "ready" ? checkoutVisits.length.toLocaleString("en-IN") : "—"}</strong>
        <p>{hasCombinedScope
          ? unified.state === "ready" ? "Signed visits awaiting checkout"
            : unified.state === "loading" ? "Loading data…" : unified.state === "restricted" ? "Access revoked." : "Data unavailable."
          : sourceMessage(checkout, "Signed visits awaiting checkout")}</p>
        {action("billing", "Open billing")}
      </section>}
    </div>}
    {statusVisitId !== null && <dialog ref={statusDialog} className="staff-overview-status-dialog"
      aria-labelledby="staff-overview-status-title" onClose={() => setStatusVisitId(null)}>
      <header>
        <div>
          <h3 id="staff-overview-status-title">Visit status</h3>
          <p>Visit #{statusVisitId} · Read-only clinical operations</p>
        </div>
        <button type="button" className="staff-overview-action" aria-label="Close visit status"
          onClick={() => statusDialog.current?.close()}>×</button>
      </header>
      {!hasCombinedScope ? <p role="alert">Access is unavailable.</p>
        : unified.state === "loading" ? <p role="status">Checking current visit status…</p>
        : unified.state !== "ready" ? <p role="alert">Could not verify this visit. Refresh to retry.</p>
        : !statusVisit ? <p role="status">This visit is no longer uniquely available in the current active snapshot. Return to the board to review.</p>
        : <>
          <div className="staff-overview-status-person">
            <strong>{statusVisit.patientName}</strong>
            <span>Doctor · {statusVisit.assignedDoctorName || "Not assigned"}</span>
          </div>
          <dl className="staff-overview-status-details">
            <div><dt>Care stage</dt><dd>{stageLabel(statusVisit.stage)}</dd></div>
            <div><dt>Current status</dt><dd>{statusVisit.status}</dd></div>
            <div><dt>Visit date</dt><dd>{statusVisit.visitDate || "Not available"}</dd></div>
            <div><dt>Priority</dt><dd>{statusVisit.emergencyPriority ? "Emergency priority" : "Routine"}</dd></div>
            <div><dt>Snapshot updated</dt><dd>{refreshedAtFormat.format(unified.at)} IST</dd></div>
          </dl>
          {now - unified.at >= OVERVIEW_FRESH_MS && <p role="status">Information may be outdated. Refresh status.</p>}
        </>}
      <footer>
        {hasCombinedScope && <button type="button" className="staff-overview-action" disabled={unified.state === "loading"}
          onClick={refreshStatus}>Refresh status</button>}
        <button type="button" className="staff-overview-action is-primary" onClick={() => statusDialog.current?.close()}>Done</button>
      </footer>
    </dialog>}
  </section>;
}
