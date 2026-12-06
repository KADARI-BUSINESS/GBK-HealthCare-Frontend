import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import ReceptionCheckInDrawer, { type CheckInPatient } from "./ReceptionCheckInDrawer";
import { followUpActions, receptionClinicDate as today } from "./receptionFollowUpRules";
import ReceptionRecentCheckIns from "./ReceptionRecentCheckIns";
import { createReceptionQueueRefresh } from "./receptionQueueRefresh";
import { addRecentCheckIn, type CheckInDetails, type RecentCheckIn } from "./recentCheckInHistory";
import "./ReceptionWorkspace.css";
import {
  getReceptionDoctors,
  getReceptionQueueSummary,
  searchReceptionPatients,
  type CheckInResult,
  type ReceptionDoctor,
  type ReceptionFollowUpLifecycle,
  type ReceptionPatient,
} from "../../api/reception";

const ReceptionFollowUps = lazy(() => import("./ReceptionFollowUps"));
const ReceptionPatientDirectory = lazy(() => import("./ReceptionPatientDirectory"));
const viewTitles = {
  overview: "reception-title",
  directory: "reception-directory-page-title",
  "follow-ups": "reception-follow-up-page-title",
};

const clinicTimeZone = "Asia/Kolkata";
const clinicDateLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: clinicTimeZone, weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const queueRefreshLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: clinicTimeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit",
});
const iconPaths = {
  search: "M21 21l-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  priority: "M3 12h4l3-7 4 14 3-7h4",
  add: "M12 5v14M5 12h14",
};

function ReceptionIcon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  );
}

function ReceptionWorkspace() {
  const [doctors, setDoctors] = useState<ReceptionDoctor[]>([]);
  const [preferredDoctorId, setPreferredDoctorId] = useState<number | null>(null);
  const [queueRefresh] = useState(() => createReceptionQueueRefresh(getReceptionQueueSummary));
  const queue = useSyncExternalStore(queueRefresh.subscribe, queueRefresh.getSnapshot);
  const [recentCheckIns, setRecentCheckIns] = useState<RecentCheckIn[]>([]);
  const [clinicDay, setClinicDay] = useState(() => today());
  const doctorRequest = useRef<Promise<ReceptionDoctor[]> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const followUpsNav = useRef<HTMLButtonElement>(null);
  const directoryNav = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<keyof typeof viewTitles>("overview");
  const viewFocus = view === "overview" ? searchInput : view === "directory" ? directoryNav : followUpsNav;
  const [followUpRevision, setFollowUpRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [patientSearch, setPatientSearch] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; results: ReceptionPatient[] }
  >({ status: "idle" });
  const [checkIn, setCheckIn] = useState<{
    patient: CheckInPatient | null;
    trigger: HTMLElement;
    sourceFollowUp?: { followUpId: number; assignedDoctorId: number | null };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<CheckInResult | null>(null);
  useEffect(() => {
    void queueRefresh.refresh();
  }, [queueRefresh]);

  useEffect(() => {
    const updateClinicDay = () => setClinicDay(today());
    const timer = window.setInterval(updateClinicDay, 60_000);
    window.addEventListener("focus", updateClinicDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateClinicDay);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    doctorRequest.current ??= getReceptionDoctors();
    doctorRequest.current
      .then((doctorOptions) => {
        if (!alive) return;
        setDoctors(doctorOptions);
      })
      .catch((cause) => { if (alive) setError(cause instanceof Error ? cause.message : "Could not load Reception workspace."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  function openFollowUpCheckIn(row: ReceptionFollowUpLifecycle, trigger: HTMLElement) {
    if (!followUpActions(row, today()).canCheckIn) return;
    setCheckIn({
      patient: { patientId: row.patientId, fullName: row.patientName },
      sourceFollowUp: { followUpId: row.followUpId, assignedDoctorId: row.assignedDoctorId },
      trigger,
    });
  }

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    if (checkIn || patientSearch.status === "loading" || !query) return;
    setPatientSearch({ status: "loading" });
    try {
      setPatientSearch({ status: "ready", results: await searchReceptionPatients(query) });
    } catch (cause) {
      setPatientSearch({ status: "error", message: cause instanceof TypeError
        ? "Could not reach the server. Check your connection and try again."
        : cause instanceof Error ? cause.message : "Patient search failed. Try again." });
    }
  }

  function completeCheckIn(result: CheckInResult, details: CheckInDetails) {
    setSuccess(result);
    setRecentCheckIns((current) => addRecentCheckIn(current, result, details));
    setPreferredDoctorId(result.assignedDoctorId);
    setCheckIn(null);
    setSearch("");
    setPatientSearch({ status: "idle" });
    void queueRefresh.refresh(true);
    if (checkIn?.sourceFollowUp || result.encounterType === "FOLLOW_UP") {
      setFollowUpRevision((value) => value + 1);
    }
  }

  const queueStatusAnnouncement = queue.status === "ready"
    ? `Waiting today, India Standard Time. Nursing: ${queue.counts.waitingForNursing}. Emergency: ${queue.counts.emergencyWaiting}.`
    : queue.status === "loading" ? "Loading queue counts…" : queue.status === "unavailable" ? "Queue counts are currently unavailable." : "";
  const searchStatus = patientSearch.status === "idle" ? "Look up the patient before creating a new record."
    : patientSearch.status === "loading" ? "Searching patient records…"
    : patientSearch.status === "ready" && patientSearch.results.length ? `${patientSearch.results.length} ${patientSearch.results.length === 1 ? "patient found" : "patients found"}`
    : patientSearch.status === "ready" ? "No matching patients. Check the search details or select New patient." : "";
  const successNotice = success && <div className="reception-success">
    <strong>Check-in complete</strong>
    <span>{success.patientName} · Visit #{success.visitNumber} · {success.assignedDoctorName}</span>
    <small>Added to the nursing queue{success.emergencyPriority ? " with emergency priority" : ""}.</small>
    <button type="button" onClick={() => {
      setSuccess(null);
      viewFocus.current?.focus();
    }} aria-label="Dismiss check-in confirmation">×</button>
  </div>;

  return <section className="reception-workspace" aria-labelledby={viewTitles[view]}>
    <p className="reception-visually-hidden" role="status">{success ? `Check-in complete for ${success.patientName}. Visit ${success.visitNumber}.` : ""}</p>
    <nav className="reception-view-nav" aria-label="Reception views">
      <button type="button" aria-current={view === "overview" ? "page" : undefined} onClick={() => setView("overview")}>Overview</button>
      <button ref={directoryNav} type="button" aria-current={view === "directory" ? "page" : undefined} onClick={() => setView("directory")}>Patient Directory</button>
      <button ref={followUpsNav} type="button" aria-current={view === "follow-ups" ? "page" : undefined} onClick={() => setView("follow-ups")}>Follow-ups</button>
    </nav>
    <div className="reception-view reception-overview" hidden={view !== "overview"}>
      <header className="reception-command-header">
        <div>
          <h1 id="reception-title">Reception</h1>
          <time dateTime={clinicDay}>{clinicDateLabel.format(new Date(clinicDay))}</time>
        </div>
        <div className="reception-command-actions">
          <button type="button" className="reception-secondary-button" disabled={queue.status === "loading"} onClick={() => void queueRefresh.refresh()}>Refresh queue</button>
          <button type="button" className="reception-primary-button" onClick={(event) => setCheckIn({ patient: null, trigger: event.currentTarget })}>
            <ReceptionIcon name="add" /> New patient
          </button>
        </div>
      </header>

      <section className="reception-queue-summary" aria-labelledby="reception-queue-scope">
        <p id="reception-queue-scope" className="reception-search-note reception-queue-scope">Waiting today · IST</p>
        <p className="reception-visually-hidden" role="status">{queueStatusAnnouncement}</p>
        <div className="reception-queue-cards">
          <article>
            <span className="reception-queue-icon"><ReceptionIcon name="clock" /></span>
            <div>
              <h2>Waiting for nursing</h2>
              <strong>{queue.status === "ready" ? queue.counts.waitingForNursing : "—"}</strong>
            </div>
          </article>
          <article className="is-urgent">
            <span className="reception-queue-icon"><ReceptionIcon name="priority" /></span>
            <div>
              <h2>Emergency waiting for nursing</h2>
              <strong>{queue.status === "ready" ? queue.counts.emergencyWaiting : "—"}</strong>
            </div>
          </article>
        </div>
        {queue.status === "loading" && <p className="reception-queue-message">Loading queue counts…</p>}
        {queue.status === "unavailable" && <p className="reception-queue-message">Queue counts are currently unavailable.</p>}
        {queue.status === "error" && <p className="reception-queue-message is-error" role="alert">Could not load queue counts. Select Refresh queue to try again.</p>}
        {queue.lastSuccessfulAt && <p className="reception-queue-message">
          Last successful refresh <time dateTime={queue.lastSuccessfulAt}>{queueRefreshLabel.format(new Date(queue.lastSuccessfulAt))} IST</time>
        </p>}
      </section>

      {error && <p className="staff-inline-error" role="alert">{error}</p>}

      <section className="reception-panel reception-overview-search"><div className="reception-panel-heading"><h2>Find a patient</h2></div>
        <form className="reception-search" onSubmit={(event) => void submitSearch(event)}>
          <div>
            <div className="reception-search-control">
              <ReceptionIcon name="search" />
              <input id="reception-search" ref={searchInput} aria-label="Patient search" value={search} onChange={(event) => {
                setSearch(event.target.value);
                setPatientSearch({ status: "idle" });
              }} placeholder="Patient ID, name or 10-digit mobile" maxLength={120} readOnly={patientSearch.status === "loading"} required />
            </div>
            <button type="submit" disabled={patientSearch.status === "loading"}>{patientSearch.status === "loading" ? "Searching…" : "Search patients"}</button>
          </div>
        </form>
        <p className={patientSearch.status === "ready" && !patientSearch.results.length ? "reception-empty" : searchStatus ? "reception-search-note" : "reception-visually-hidden"} role="status">{searchStatus}</p>
        {patientSearch.status === "error" && <p className="reception-search-error" role="alert">{patientSearch.message}</p>}
        {patientSearch.status === "ready" && patientSearch.results.length > 0 &&
          <ul className="reception-patient-results">
            {patientSearch.results.map((patient) => <li key={patient.patientId}>
              <div>
                <strong>{patient.fullName}</strong>
                <span>ID {patient.patientId} · {patient.age} yrs · {patient.gender}</span>
                <small>{patient.mobileNumber}{patient.email ? ` · ${patient.email}` : ""}</small>
              </div>
              <button type="button" className="reception-secondary-button" aria-label={`Check in ${patient.fullName}, patient ID ${patient.patientId}`}
                onClick={(event) => setCheckIn({ patient, trigger: event.currentTarget })}>Check in</button>
            </li>)}
          </ul>
        }
      </section>

      {successNotice}
      <ReceptionRecentCheckIns entries={recentCheckIns} />
    </div>
    {view === "directory" && <div className="reception-view">
      {successNotice}
      <Suspense fallback={<header className="reception-command-header"><div><h1 id="reception-directory-page-title">Patient Directory</h1><p role="status">Loading directory…</p></div></header>}>
        <ReceptionPatientDirectory onCheckIn={(patient, trigger) => setCheckIn({
          patient: {
            ...patient,
            age: patient.age ?? undefined,
            gender: patient.gender ?? undefined,
            mobileNumber: patient.mobileNumber ?? undefined,
          },
          trigger,
        })} />
      </Suspense>
    </div>}
    {view === "follow-ups" && <div className="reception-view">
      <Suspense fallback={<header className="reception-command-header">
        <div><h1 id="reception-follow-up-page-title">Follow-ups</h1><p role="status">Loading follow-up management…</p></div>
      </header>}>
        <ReceptionFollowUps clinicToday={clinicDay} checkInRevision={followUpRevision} onCheckIn={openFollowUpCheckIn} notification={successNotice} />
      </Suspense>
    </div>}
    {checkIn && <ReceptionCheckInDrawer patient={checkIn.patient} sourceFollowUp={checkIn.sourceFollowUp} visitDate={today()}
      doctors={doctors} doctorsLoading={loading} preferredDoctorId={preferredDoctorId} trigger={checkIn.trigger}
      fallbackFocus={viewFocus} onClose={() => setCheckIn(null)} onSuccess={completeCheckIn} />}
  </section>;
}

export default ReceptionWorkspace;
