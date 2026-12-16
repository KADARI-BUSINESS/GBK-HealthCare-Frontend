import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, MouseEvent, RefObject } from "react";
import ReceptionCheckInDrawer, { type CheckInPatient, type ReceptionExistingTarget } from "./ReceptionCheckInDrawer";
import { followUpActions, receptionClinicDate as today } from "./receptionFollowUpRules";
import ReceptionRecentCheckIns from "./ReceptionRecentCheckIns";
import { createReceptionQueueRefresh } from "./receptionQueueRefresh";
import { addRecentCheckIn, receptionQueueStatusLabel, type CheckInDetails, type RecentCheckIn } from "./recentCheckInHistory";
import { staffTaskUrl, type ReceptionTask } from "./staffTasks";
import { checkInReceiptSlot } from "../../api/receptionCheckInAttempt";
import type { ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";
import "./ReceptionWorkspace.css";
import "./ReceptionPremium.css";
import {
  getReceptionCheckInReceipt,
  getReceptionDoctors,
  getReceptionQueueSummary,
  searchReceptionPatients,
  type CheckInReceipt,
  type CheckInResult,
  type ReceptionDoctor,
  type ReceptionFollowUpLifecycle,
  type ReceptionPatient,
} from "../../api/reception";

const ReceptionFollowUps = lazy(() => import("./ReceptionFollowUps"));
const ReceptionPatientDirectory = lazy(() => import("./ReceptionPatientDirectory"));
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
};

function ReceptionIcon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  );
}

function ReceptionWorkspace({ staffId, view, leaveGuardRef, fallbackFocus, onContinueToVitals, onOpenExisting, canOpenNursing, canOpenBilling, openNewPatientRef, onCheckInConfirmed }: {
  canOpenNursing: boolean;
  canOpenBilling: boolean;
  onOpenExisting: (target: ReceptionExistingTarget) => void;
  staffId: number;
  onContinueToVitals?: (event: MouseEvent<HTMLAnchorElement>, visitId: number) => void;
  view: ReceptionTask | null;
  leaveGuardRef: ClinicalLeaveGuard;
  fallbackFocus: RefObject<HTMLElement | null>;
  openNewPatientRef: RefObject<((trigger: HTMLElement) => void) | null>;
  onCheckInConfirmed: () => void;
}) {
  const [doctors, setDoctors] = useState<ReceptionDoctor[]>([]);
  const [preferredDoctorId, setPreferredDoctorId] = useState<number | null>(null);
  const [queueRefresh] = useState(() => createReceptionQueueRefresh(getReceptionQueueSummary));
  const queue = useSyncExternalStore(queueRefresh.subscribe, queueRefresh.getSnapshot);
  const [recentCheckIns, setRecentCheckIns] = useState<RecentCheckIn[]>([]);
  const [clinicDay, setClinicDay] = useState(() => today());
  const doctorRequest = useRef<Promise<ReceptionDoctor[]> | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const [followUpRevision, setFollowUpRevision] = useState(0);
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const [search, setSearch] = useState("");
  const searchWork = useRef({ revision: 0, timer: undefined as number | undefined });
  const [patientSearch, setPatientSearch] = useState<
    | { status: "idle" | "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; results: ReceptionPatient[] }
  >({ status: "idle" });
  const [previousView, setPreviousView] = useState(view);
  if (previousView !== view) {
    setPreviousView(view);
    setPatientSearch({ status: "idle" });
  }
  useEffect(() => {
    const work = searchWork.current;
    return () => { window.clearTimeout(work.timer); work.revision++; };
  }, [view]);
  const [checkIn, setCheckIn] = useState<{
    patient: CheckInPatient | null;
    trigger: HTMLElement;
    sourceFollowUp?: { followUpId: number; assignedDoctorId: number | null };
  } | null>(null);
  const pendingExisting = useRef<ReceptionExistingTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [doctorLoadRevision, setDoctorLoadRevision] = useState(0);
  const needsDoctors = Boolean(view || checkIn);
  const recoveryButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<CheckInReceipt | null>(null);
  const [receiptSlot] = useState(() => checkInReceiptSlot(staffId));
  const [pendingReceipt, setPendingReceipt] = useState(receiptSlot.read);
  const [receiptStatus, setReceiptStatus] = useState<"ready" | "loading" | "unconfirmed">("ready");
  const receiptRequest = useRef<AbortController | null>(null);

  useEffect(() => () => receiptRequest.current?.abort(), []);
  useEffect(() => {
    if (view === "check-in") void queueRefresh.refresh();
  }, [queueRefresh, view]);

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
    if (!needsDoctors) return;
    let alive = true;
    doctorRequest.current ??= getReceptionDoctors();
    doctorRequest.current
      .then((doctorOptions) => {
        if (!alive) return;
        setDoctors(doctorOptions);
        setError("");
      })
      .catch((cause) => {
        if (!alive) return;
        doctorRequest.current = null;
        setError(cause instanceof Error ? cause.message : "Could not load available Doctors.");
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [needsDoctors, doctorLoadRevision]);

  function retryDoctors() {
    doctorRequest.current = null;
    setLoading(true);
    setError("");
    setDoctorLoadRevision((value) => value + 1);
  }

  useImperativeHandle(openNewPatientRef, () => (trigger: HTMLElement) => {
    if (pendingReceipt) {
      recoveryButton.current?.focus();
      return;
    }
    if (checkIn || workspace.current?.querySelector("dialog[open]")) return;
    window.clearTimeout(searchWork.current.timer);
    if (!doctorRequest.current) retryDoctors();
    setSuccess(null);
    setCheckIn({ patient: null, trigger });
  });

  useEffect(() => {
    leaveGuardRef.current = async () => !checkIn && !workspace.current?.querySelector("dialog[open]");
    return () => { leaveGuardRef.current = null; };
  }, [checkIn, leaveGuardRef]);

  // Wait for the drawer to unmount and its existing leave guard to be released.
  useEffect(() => {
    if (checkIn || !pendingExisting.current) return;
    const target = pendingExisting.current;
    pendingExisting.current = null;
    onOpenExisting(target);
  }, [checkIn, onOpenExisting]);

  function openFollowUpCheckIn(row: ReceptionFollowUpLifecycle, trigger: HTMLElement) {
    if (!followUpActions(row, today()).canCheckIn) return;
    setCheckIn({
      patient: { patientId: row.patientId, fullName: row.patientName },
      sourceFollowUp: { followUpId: row.followUpId, assignedDoctorId: row.assignedDoctorId },
      trigger,
    });
  }

  async function submitSearch(event?: FormEvent<HTMLFormElement>, value = search) {
    event?.preventDefault();
    window.clearTimeout(searchWork.current.timer);
    const query = value.trim();
    if (checkIn || !query) return;
    const revision = ++searchWork.current.revision;
    setPatientSearch({ status: "loading" });
    try {
      const results = await searchReceptionPatients(query);
      if (revision === searchWork.current.revision) setPatientSearch({ status: "ready", results });
    } catch (cause) {
      if (revision !== searchWork.current.revision) return;
      setPatientSearch({ status: "error", message: cause instanceof TypeError
        ? "Could not reach the server. Check your connection and try again."
        : cause instanceof Error ? cause.message : "Patient search failed. Try again." });
    }
  }

  function changeSearch(value: string) {
    window.clearTimeout(searchWork.current.timer);
    searchWork.current.revision++;
    setSearch(value);
    setPatientSearch({ status: "idle" });
    const query = value.trim();
    if (/^\d{5,}$/.test(query) || (!/^\d+$/.test(query) && query.length >= 3)) {
      searchWork.current.timer = window.setTimeout(() => void submitSearch(undefined, value), 450);
    }
  }

  function completeCheckIn(result: CheckInResult, details: CheckInDetails) {
    setSuccess(result);
    setRecentCheckIns((current) => addRecentCheckIn(current, result, details));
    setPreferredDoctorId(result.assignedDoctorId);
    setCheckIn(null);
    window.clearTimeout(searchWork.current.timer);
    searchWork.current.revision++;
    setSearch("");
    setPatientSearch({ status: "idle" });
    void queueRefresh.refresh(true);
    setDirectoryRevision((value) => value + 1);
    onCheckInConfirmed();
    if (checkIn?.sourceFollowUp || result.encounterType === "FOLLOW_UP") {
      setFollowUpRevision((value) => value + 1);
    }
  }

  async function recoverCheckIn() {
    if (!pendingReceipt || receiptRequest.current) return;
    const controller = new AbortController();
    receiptRequest.current = controller;
    setReceiptStatus("loading");
    try {
      const receipt = await getReceptionCheckInReceipt(pendingReceipt, controller.signal);
      if (controller.signal.aborted) return;
      receiptSlot.clear(pendingReceipt);
      setPendingReceipt(null);
      setSuccess(receipt);
      setRecentCheckIns((current) => addRecentCheckIn(current, receipt, { confirmedAt: new Date().toISOString() }));
      setFollowUpRevision((current) => current + 1);
      setDirectoryRevision((value) => value + 1);
      onCheckInConfirmed();
      void queueRefresh.refresh(true);
      requestAnimationFrame(() => fallbackFocus.current?.focus());
    } catch {
      if (!controller.signal.aborted) setReceiptStatus("unconfirmed");
    } finally {
      receiptRequest.current = null;
    }
  }

  const queueStatusAnnouncement = queue.status === "ready"
    ? `Waiting today, India Standard Time. Nursing: ${queue.counts.waitingForNursing}. Emergency: ${queue.counts.emergencyWaiting}.`
    : queue.status === "loading" ? "Loading queue counts…" : queue.status === "unavailable" ? "Queue counts are currently unavailable." : "";
  const searchStatus = patientSearch.status === "idle" ? "Search first to avoid duplicate patient records."
    : patientSearch.status === "loading" ? "Searching patient records…"
    : patientSearch.status === "ready" && patientSearch.results.length ? `${patientSearch.results.length} ${patientSearch.results.length === 1 ? "patient found" : "patients found"}`
    : patientSearch.status === "ready" ? "No matching patients. Check the search details or select New patient." : "";
  const successNotice = success && <div className="reception-success reception-premium-success">
    <strong>Check-in complete</strong>
    <span>{success.patientName} · Visit #{success.visitNumber} · Visit ID {success.visitId} · {success.assignedDoctorName}</span>
    <small>At check-in: {receptionQueueStatusLabel(success.nursingQueueStatus) || "Unavailable"}</small>
    {onContinueToVitals && Number.isSafeInteger(success.visitId) && success.visitId > 0 &&
      <a className="reception-vitals-link" href={staffTaskUrl("opd-queue").href}
        onClick={(event) => onContinueToVitals(event, success.visitId)}>
        {success.nursingQueueStatus === "HANDED_OFF" ? "View OPD status" : "Continue to vitals"}
      </a>}
    <button type="button" onClick={() => {
      setSuccess(null);
      (searchInput.current?.offsetParent ? searchInput.current : fallbackFocus.current)?.focus();
    }} aria-label="Dismiss check-in confirmation">×</button>
  </div>;

  if (!view && !checkIn && !success && !pendingReceipt) return null;

  if (pendingReceipt) return <section ref={workspace} className="reception-workspace" aria-labelledby="staff-task-title">
    <div className="reception-panel reception-recovery">
      <h2>Check-in awaiting confirmation</h2>
      <p>Look up the previous check-in before creating another visit. An unavailable receipt does not establish whether the original check-in succeeded.</p>
      <p>Reference <code>{pendingReceipt}</code></p>
      {receiptStatus === "unconfirmed" && <p role="alert">The receipt could not be confirmed. Ask your clinic administrator to reconcile the request using this reference, then check again.</p>}
      <button ref={recoveryButton} type="button" className="reception-primary-button" disabled={receiptStatus === "loading"} onClick={() => void recoverCheckIn()}>
        {receiptStatus === "loading" ? "Checking receipt..." : "Check receipt"}
      </button>
    </div>
  </section>;

  return <section ref={workspace} className="reception-workspace" aria-labelledby="staff-task-title">
    <p className="reception-visually-hidden" role="status">{success ? `Check-in complete for ${success.patientName}. Visit ${success.visitNumber}.` : ""}</p>
    {!view && successNotice}
    {view === "check-in" && <div className="reception-view reception-check-in reception-premium">
      <header className="reception-command-header">
        <div>
          <time dateTime={clinicDay}>{clinicDateLabel.format(new Date(clinicDay))}</time>
        </div>
        <div className="reception-command-actions">
          <button type="button" className="reception-secondary-button" disabled={queue.status === "loading"} onClick={() => void queueRefresh.refresh()}>Refresh queue</button>
        </div>
      </header>

      <section className="reception-queue-summary" aria-labelledby="reception-queue-scope">
        <p id="reception-queue-scope" className="reception-search-note reception-queue-scope">Today’s nursing queue · IST</p>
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
              <h2>Emergency</h2>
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
      {successNotice}
      {error && <p className="staff-inline-error" role="alert">{error}</p>}

      <section className="reception-panel reception-overview-search"><div className="reception-panel-heading"><h2>Find a patient</h2></div>
        <form className="reception-search" onSubmit={(event) => void submitSearch(event)}>
          <div>
            <div className="reception-search-control">
              <ReceptionIcon name="search" />
              <input id="reception-search" ref={searchInput} aria-label="Patient search" value={search} onChange={(event) => changeSearch(event.target.value)} placeholder="Patient ID, name or mobile" maxLength={120} required />
            </div>
            <button type="submit" disabled={patientSearch.status === "loading"}>{patientSearch.status === "loading" ? "Searching…" : "Search"}</button>
          </div>
        </form>
        <p className={patientSearch.status === "ready" && !patientSearch.results.length ? "reception-empty" : searchStatus ? "reception-search-note" : "reception-visually-hidden"} role="status">{searchStatus}</p>
        {patientSearch.status === "error" && <div className="reception-search-retry">
          <p className="reception-search-error" role="alert">{patientSearch.message}</p>
          <button type="button" className="reception-secondary-button" onClick={() => void submitSearch()}>Retry search</button>
        </div>}
        {patientSearch.status === "ready" && patientSearch.results.length > 0 &&
          <ul className="reception-patient-results">
            {patientSearch.results.map((patient) => <li key={patient.patientId}>
              <div>
                <strong>{patient.fullName}</strong>
                <span>ID {patient.patientId} · {patient.age} yrs · {patient.gender}</span>
                <small>{patient.mobileNumber} · Registered {patient.registeredVisitDate ? new Date(patient.registeredVisitDate).toLocaleDateString("en-IN", { timeZone: "UTC" }) : "date unavailable"}</small>
              </div>
              <button type="button" className="reception-secondary-button" aria-label={`Check in ${patient.fullName}, patient ID ${patient.patientId}`}
                onClick={(event) => setCheckIn({ patient, trigger: event.currentTarget })}>Check in</button>
            </li>)}
          </ul>
        }
      </section>

      <ReceptionRecentCheckIns entries={recentCheckIns} />



    </div>}
    {view === "directory" && <div className="reception-view">
      {successNotice}
      <Suspense fallback={<p role="status">Loading directory...</p>}>
        <ReceptionPatientDirectory checkInRevision={directoryRevision} onCheckIn={(patient, trigger) => setCheckIn({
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
      <Suspense fallback={<p role="status">Loading follow-ups...</p>}>
        <ReceptionFollowUps clinicToday={clinicDay} checkInRevision={followUpRevision} onCheckIn={openFollowUpCheckIn} notification={successNotice} />
      </Suspense>
    </div>}
    {checkIn && <ReceptionCheckInDrawer staffId={staffId} patient={checkIn.patient} sourceFollowUp={checkIn.sourceFollowUp} visitDate={today()}
      doctors={doctors} doctorsLoading={loading} doctorsError={error} onRetryDoctors={retryDoctors} preferredDoctorId={preferredDoctorId} trigger={checkIn.trigger}
      fallbackFocus={fallbackFocus} onClose={() => setCheckIn(null)} onSuccess={completeCheckIn}
      canOpenNursing={canOpenNursing} canOpenBilling={canOpenBilling} onOpenExisting={(target) => {
        pendingExisting.current = target; setCheckIn(null);
      }} />}
  </section>;
}

export default ReceptionWorkspace;
