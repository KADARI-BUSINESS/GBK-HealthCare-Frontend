import { useEffect, useRef, useState, type MouseEvent } from "react";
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
  { label: "Today's visits", detail: "Unique clinic encounters", icon: "M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 10h6" },
  { label: "Waiting", detail: "Authoritatively waiting for Doctor", icon: "M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z" },
  { label: "With doctor", detail: "Claimed, consultation or on hold", icon: "M4 4v5a4 4 0 0 0 8 0V4M3 4h3m4 0h3M8 13v2a5 5 0 0 0 10 0v-2m2-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" },
  { label: "Completed", detail: "Checkout complete", icon: "m8 12 3 3 5-6m6 3a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z" },
];
const stages: { id: FlowStage; label: string }[] = [
  { id: "intake", label: "Intake" },
  { id: "waiting", label: "Waiting" },
  { id: "consultation", label: "Consultation" },
  { id: "checkout", label: "Checkout" },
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
    case "stale": return `Data out of date. Last available at ${refreshedAtFormat.format(source.at)} IST.`;
    case "ready": return empty;
    case "restricted": return "Access required.";
  }
}

export default function StaffOverview({ roles, onNavigate }: {
  roles: readonly StaffRole[];
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, task: StaffTask) => void;
}) {
  const [view, setView] = useState<"board" | "table">("board");
  const [revision, setRevision] = useState(0);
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
      setUnified({ state: "ready", data: readStaffOpdOverview(data), at: Date.now() });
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
  const refreshing = unified.state === "loading" || sources.some((source) => source.state === "loading");
  const unifiedItems = unified.state === "ready" ? [
    ...unified.data.flow.intake,
    ...unified.data.flow.waiting,
    ...unified.data.flow.consultation,
    ...unified.data.flow.checkout,
  ] : [];
  const unifiedValues = unified.state === "ready"
    ? [unified.data.summary.todaysVisits, unified.data.summary.waitingForDoctor,
      unified.data.summary.withDoctor, unified.data.summary.completedCheckout]
    : null;

  function action(task: StaffTask, label: string, primary = false) {
    return <a className={primary ? "staff-overview-action is-primary" : "staff-overview-action"}
      href={staffTaskUrl(task).href} onClick={(event) => onNavigate(event, task)}>
      {primary && <Icon path="M12 5v14M5 12h14" />}{label}
    </a>;
  }

  function visitAction(visit: FlowVisit) {
    return action(visit.stage === "intake" ? "opd-queue" : "billing", visit.stage === "intake" ? "Open OPD queue" : "Open billing");
  }

  function unifiedVisitAction(visit: StaffOpdItem) {
    if (visit.action === "OPEN_OPD_QUEUE") return action("opd-queue", "Open OPD queue");
    if (visit.action === "OPEN_BILLING") return action("billing", "Open billing");
    return null;
  }


  function statusMessage(stage: FlowStage) {
    if (stage === "waiting" || stage === "consultation") return "Requires future OPD integration.";
    const source = stage === "intake" ? intake : checkout;
    if (source.state === "restricted") return stage === "intake" ? "Requires Nursing access." : "Requires Checkout access.";
    if (stage === "intake" && intake.state === "ready" && intake.data.length > 0 && intakeVisits.length === 0) {
      return "Matching visits appear under Checkout.";
    }
    return sourceMessage(source, stage === "intake" ? "No active Nursing intake." : "No visits pending checkout.");
  }

  return <section className="staff-overview" aria-labelledby="staff-overview-title">
    <header className="staff-overview-heading">
      <div>
        <h2 id="staff-overview-title">Clinic overview</h2>
        <time dateTime={clinicDay}>{clinicDateFormat.format(now)} · IST</time>
      </div>
      <div className="staff-overview-controls">
        {sources.length > 0 && <button className="staff-overview-action" type="button"
          onClick={() => { setNow(Date.now()); if (hasCombinedScope) setUnified({ state: "loading" }); setRevision((current) => current + 1); }}>
          <Icon path="M20 11a8 8 0 1 0-2 6m2-12v6h-6" /> Refresh
        </button>}
        {canCheckIn && action("check-in", "Check-in", true)}
      </div>
      <p className="staff-overview-freshness" role="status">
        {hasCombinedScope
          ? unified.state === "loading" ? "Refreshing authorized Staff OPD overview…"
            : unified.state === "ready"
              ? now - unified.at >= OVERVIEW_FRESH_MS
                ? `Stale snapshot · Last updated ${refreshedAtFormat.format(unified.at)} IST`
                : `Updated ${refreshedAtFormat.format(unified.at)} IST`
              : unified.state === "restricted" ? "Unified overview access was revoked."
                : unified.state === "error" ? unified.message
                  : "Current data unavailable. Refresh to retry."
          : sources.length === 0 ? "Ask your clinic administrator for Staff task access."
          : refreshing ? "Refreshing authorized sources…"
            : partialLatest ? `${allReady ? "Updated" : "Some sources unavailable · Latest update"} ${refreshedAtFormat.format(partialLatest)} IST`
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

    <section className="staff-overview-flow" aria-labelledby="staff-flow-title">
      <header className="staff-overview-flow-header">
        <div>
          <h3 id="staff-flow-title">Live patient flow</h3>
          <p>{hasCombinedScope ? "Authorized clinic-wide operational projection." : "Authorized Nursing and Checkout queues."}</p>
        </div>
        <div className="staff-overview-switch" role="group" aria-label="Patient flow view">
          <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
        </div>
      </header>
      {view === "board" ? <div className="staff-overview-board">
        {stages.map(({ id, label }) => {
          const items: StaffOpdItem[] | FlowVisit[] = hasCombinedScope && unified.state === "ready"
            ? unified.data.flow[id]
            : id === "intake" ? intakeVisits : id === "checkout" ? checkoutVisits : [];
          return <section key={id} className="staff-overview-stage" data-stage={id} aria-labelledby={`staff-stage-${id}`}>
            <h4 id={`staff-stage-${id}`}>{label}</h4>
            {items.length ? <ul>
              {items.map((visit) => "patientName" in visit
                ? <li key={visit.visitId}>
                    <strong>{visit.patientName}</strong>
                    <small>Visit #{visit.visitId}{visit.visitDate && ` · ${visit.visitDate}`}</small>
                    {visit.assignedDoctorName && <p>{visit.assignedDoctorName}</p>}
                    <div className="staff-overview-visit-status">{visit.status}</div>
                    {visit.emergencyPriority && <span className="staff-overview-emergency">Emergency priority</span>}
                    {unifiedVisitAction(visit)}
                  </li>
                : <li key={visit.visitId}>
                    <strong>{visit.name}</strong>
                    <small>Visit #{visit.visitId}</small>
                    {visit.doctor && <p>{visit.doctor}</p>}
                    <div className="staff-overview-visit-status">{visit.status}</div>
                    {visit.stage === "intake" && visit.emergency && <span className="staff-overview-emergency">Emergency priority</span>}
                    {visit.stage === "intake" && visit.elapsed !== null && <small>Since check-in · {formatQueueElapsed(visit.elapsed)}</small>}
                    {visitAction(visit)}
                  </li>)}
            </ul> : <p className="staff-overview-stage-note">{
              hasCombinedScope
                ? unified.state === "loading" ? "Loading data…"
                  : unified.state === "error" ? unified.message
                    : unified.state === "restricted" ? "Unified overview access is unavailable."
                      : unified.state === "stale" ? "Data out of date. Refresh to retry."
                        : "No active encounters in this stage."
                : statusMessage(id)
            }</p>}
          </section>;
        })}
      </div> : <>
        <div className="staff-overview-table" tabIndex={0} role="region" aria-label="Patient flow table">
          <table>
            <thead><tr><th scope="col">Patient / visit</th><th scope="col">Assigned doctor</th><th scope="col">Stage and status</th><th scope="col">Next action</th></tr></thead>
            <tbody>{hasCombinedScope && unified.state === "ready"
              ? unifiedItems.map((visit) => <tr key={visit.visitId}>
                  <th scope="row">{visit.patientName}<small>Visit #{visit.visitId}{visit.visitDate ? ` · ${visit.visitDate}` : ""}</small></th>
                  <td>{visit.assignedDoctorName || "—"}</td>
                  <td><strong>{visit.stage === "intake" ? "Intake" : visit.stage === "waiting" ? "Waiting" : visit.stage === "consultation" ? "Consultation" : "Checkout"}</strong><small>{visit.status}</small>
                    {visit.emergencyPriority && <span className="staff-overview-emergency">Emergency priority</span>}
                  </td>
                  <td>{unifiedVisitAction(visit)}</td>
                </tr>)
              : [...intakeVisits, ...checkoutVisits].map((visit) => <tr key={visit.visitId}>
                  <th scope="row">{visit.name}<small>Visit #{visit.visitId}</small></th>
                  <td>{visit.doctor || "—"}</td>
                  <td><strong>{visit.stage === "intake" ? "Intake" : "Checkout"}</strong><small>{visit.status}</small>
                    {visit.stage === "intake" && visit.emergency && <span className="staff-overview-emergency">Emergency priority</span>}
                    {visit.stage === "intake" && visit.elapsed !== null && <small>Since check-in · {formatQueueElapsed(visit.elapsed)}</small>}
                  </td>
                  <td>{visitAction(visit)}</td>
                </tr>)}</tbody>
          </table>
        </div>
        {intakeVisits.length === 0 && <p className="staff-overview-table-note">Intake · {statusMessage("intake")}</p>}
        {checkoutVisits.length === 0 && <p className="staff-overview-table-note">Checkout · {statusMessage("checkout")}</p>}
      </>}
    </section>

    {(canCheckIn || checkout.state !== "restricted") && <div className="staff-overview-summaries">
      {canCheckIn && <section className="staff-overview-summary" aria-labelledby="staff-followups-title">
        <h3 id="staff-followups-title">Follow-ups today</h3>
        <strong>{appointments.state === "ready" ? countOverviewFollowUps(appointments.data, clinicDay).toLocaleString("en-IN") : "—"}</strong>
        <p>{sourceMessage(appointments, "Scheduled for today · IST")}</p>
        {action("follow-ups", "Manage appointments")}
      </section>}
      {checkout.state !== "restricted" && <section className="staff-overview-summary" aria-labelledby="staff-checkout-title">
        <h3 id="staff-checkout-title">Pending checkout</h3>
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
  </section>;
}
