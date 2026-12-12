import { formatClinicCheckIn, formatQueueElapsed } from "./staff/queueTime";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, Ref } from "react";
import {
  addConsultationAddendum,
  claimDoctorEncounter,
  getConsultation,
  getConsultationAddenda,
  getDoctorNursingIntake,
  getDoctorOpdQueue,
  getDoctorTodaysVisitCount,
  getRelevantPatientHistory,
  holdDoctorConsultation,
  resumeDoctorConsultation,
  saveConsultationDraft,
  signConsultation,
  startDoctorConsultation,
  type ConsultationAddendum,
  type ConsultationDraft,
  type DoctorConsultation,
  type DoctorOpdQueueItem,
  type HistoricalVisit,
  type NursingIntake,
} from "../api/doctorOpd";
import PatientEducationPanel from "./anatomy/PatientEducationPanel";
import ClinicalOrdersPanel from "./ClinicalOrdersPanel";
import ConsultationReview from "./ConsultationReview";
import { useClinicalDraftGuard, type ClinicalLeaveGuard } from "./common/useClinicalDraftGuard";
import "./DoctorOpdWorkspace.css";

const presentingComplaintsLimit = 1000;

const blankDraft: ConsultationDraft = {
  chiefComplaints: "",
  presentIllness: "",
  generalExamination: "",
  heartExamination: "",
  lungsExamination: "",
  abdomenExamination: "",
  rectalExamination: "",
  diagnosis: "",
  assessment: "",
  treatmentPlan: "",
  doctorNotes: "",
};
const display = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === ""
    ? "Not recorded"
    : String(value);

const queueStatuses: Record<DoctorOpdQueueItem["status"], string> = {
  WAITING: "Waiting", CLAIMED: "Claimed", IN_CONSULTATION: "In consultation",
  ON_HOLD: "On hold", CONSULTATION_SIGNED: "Completed",
};

function withUnit(value: number | null | undefined, unit: string) {
  return value == null ? "Not recorded" : `${value} ${unit}`;
}

function patientInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
}

function PatientIdentity({ item, headingRef }: { item: DoctorOpdQueueItem; headingRef?: Ref<HTMLHeadingElement> }) {
  return <div className="doctor-patient-identity">
    <span className="doctor-patient-initials" aria-hidden="true">{patientInitials(item.patientName)}</span>
    <div>
      {headingRef ? <h2 ref={headingRef} tabIndex={-1}>{item.patientName}</h2> : <strong>{item.patientName}</strong>}
      <small>Patient #{item.patientId}{headingRef && <> &middot; Visit #{item.patientVisitId}</>}
        {item.patientAge != null && <> &middot; {item.patientAge} yrs</>}
        {item.patientGender && <> &middot; {item.patientGender}</>}
      </small>
    </div>
  </div>;
}

function ConsultationVitals({ intake }: { intake: NursingIntake["intake"] | undefined }) {
  const systolic = intake?.bpSystolic;
  const diastolic = intake?.bpDiastolic;
  const celsius = intake?.temperatureC;
  const fahrenheit = celsius == null ? "Not recorded" : `${(celsius * 9 / 5 + 32).toFixed(1)} °F`;
  const measurements = [
    ["Blood pressure", systolic == null && diastolic == null
      ? "Not recorded" : `${systolic ?? "—"}/${diastolic ?? "—"} mmHg`],
    ["Pulse", withUnit(intake?.pulseRate, "bpm")],
    ["Temperature", fahrenheit],
    ["Oxygen saturation", withUnit(intake?.oxygenSaturation, "%")],
    ["Respiratory rate", withUnit(intake?.respiratoryRate, "breaths/min")],
    ["Weight", withUnit(intake?.weightKg, "kg")],
  ];
  return <dl className="doctor-opd-vitals" aria-label="Nursing vital signs">
    {measurements.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

const workspaceSections = { record: "Clinical record", context: "Nursing & history", orders: "Clinical orders" } as const;

function consultationDraft(consultation: DoctorConsultation): ConsultationDraft {
  const draft = { ...blankDraft };
  for (const key of Object.keys(draft) as (keyof ConsultationDraft)[]) draft[key] = consultation[key] ?? "";
  return draft;
}

function DoctorOpdWorkspace({ active, leaveGuard, onOpenVisit, onOpenTodaysVisits }: {
  active: boolean;
  leaveGuard: ClinicalLeaveGuard;
  onOpenVisit: (id: number) => void;
  onOpenTodaysVisits: () => void;
}) {
  const [queueFilter, setQueueFilter] = useState("active");
  const [queueSearch, setQueueSearch] = useState("");
  const [queue, setQueue] = useState<DoctorOpdQueueItem[]>([]);
  const ordersTab = useRef<HTMLButtonElement>(null);
  const queueSearchInput = useRef<HTMLInputElement>(null);
  const encounterHeading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<DoctorOpdQueueItem | null>(null);
  const [consultation, setConsultation] = useState<DoctorConsultation | null>(
    null,
  );
  const [draft, setDraft] = useState<ConsultationDraft>(blankDraft);
  const [workspaceSection, setWorkspaceSection] = useState<keyof typeof workspaceSections>("record");
  const [orderDraftActive, setOrderDraftActive] = useState(false);
  const [contextUnavailable, setContextUnavailable] = useState<string[]>([]);
  const [intake, setIntake] = useState<NursingIntake | null>(null);
  const [history, setHistory] = useState<HistoricalVisit[]>([]);
  const [addenda, setAddenda] = useState<ConsultationAddendum[]>([]);
  const [addendumText, setAddendumText] = useState("");
  const [todaysVisits, setTodaysVisits] = useState<number | null>(null);
  const [countRevision, setCountRevision] = useState(0);
  const [queueAvailable, setQueueAvailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const signInFlight = useRef(false);
  const [pendingQueueActions, setPendingQueueActions] = useState<Set<number>>(
    new Set(),
  );
  const queueActionsInFlight = useRef(new Set<number>());
  const encounterNavigationPending = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const selectedEncounterId = selected?.queueEntryId;
  useEffect(() => {
    if (selectedEncounterId) encounterHeading.current?.focus({ preventScroll: true });
  }, [selectedEncounterId]);
  const queueRequest = useRef<Promise<DoctorOpdQueueItem[]> | null>(null);
  const dirty = Boolean(addendumText.trim()) || orderDraftActive || Boolean(
    consultation && (Object.keys(draft) as (keyof ConsultationDraft)[]).some((key) => draft[key] !== (consultation[key] ?? "")),
  );
  useClinicalDraftGuard(dirty, busy || pendingQueueActions.size > 0, leaveGuard);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void getDoctorTodaysVisitCount(controller.signal).then((count) => {
      if (!controller.signal.aborted) setTodaysVisits(count);
    }).catch(() => {
      if (!controller.signal.aborted) setTodaysVisits(null);
    });
    return () => controller.abort();
  }, [active, countRevision]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const result = await getDoctorOpdQueue();
      if (!Array.isArray(result)) throw new Error("The server returned an unexpected Doctor queue.");
      setQueue(result);
      setQueueAvailable(true);
      setSelected((current) => current
        ? result.find((item) => item.queueEntryId === current.queueEntryId && item.patientVisitId === current.patientVisitId) ?? current
        : null);
    } catch (cause) {
      setQueueAvailable(false);
      throw cause;
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    if (!active || queueRequest.current) return;
    let alive = true;
    const request = getDoctorOpdQueue();
    queueRequest.current = request;
    request
      .then((items) => {
        if (!Array.isArray(items)) throw new Error("The server returned an unexpected Doctor queue.");
        if (alive) {
          setQueue(items);
          setQueueAvailable(true);
        }
      })
      .catch((cause) => {
        if (alive) {
          setQueueAvailable(false);
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load Doctor queue.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      queueRequest.current = null;
    };
  }, [active]);

  async function open(item: DoctorOpdQueueItem) {
    setSelected(item);
    setWorkspaceSection("record");
    setOrderDraftActive(false);
    setAddendumText("");
    setError("");
    setSuccess("");
    setConsultation(null);
    setContextUnavailable([]);
    setIntake(null);
    setHistory([]);
    setAddenda([]);
    setDraft(blankDraft);
    setBusy(true);
    try {
      const [consult, signedIntake, prior, amendments] = await Promise.allSettled([
        getConsultation(item.queueEntryId),
        getDoctorNursingIntake(item.queueEntryId),
        getRelevantPatientHistory(item.queueEntryId),
        getConsultationAddenda(item.queueEntryId),
      ]);
      setContextUnavailable([
        ...(signedIntake.status === "rejected" ? ["Nursing handoff"] : []),
        ...(prior.status === "rejected" ? ["Patient history"] : []),
        ...(amendments.status === "rejected" ? ["Addenda"] : []),
      ]);
      if (signedIntake.status === "fulfilled") setIntake(signedIntake.value);
      if (prior.status === "fulfilled") setHistory(prior.value);
      if (amendments.status === "fulfilled") setAddenda(amendments.value);
      if (consult.status === "rejected") throw consult.reason;
      setConsultation(consult.value);
      setDraft(consultationDraft(consult.value));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load this encounter workspace.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function enter(item: DoctorOpdQueueItem) {
    if (busy || refreshing || queueActionsInFlight.current.size || encounterNavigationPending.current) return;
    if (!Object.hasOwn(queueStatuses, item.status)) return;
    if (!Number.isSafeInteger(item.queueEntryId) || item.queueEntryId < 1) {
      setError("This encounter has an invalid queue ID. Refresh the queue and try again.");
      return;
    }
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      if (busy || refreshing || queueActionsInFlight.current.size) return;
      queueActionsInFlight.current.add(item.queueEntryId);
      setPendingQueueActions(new Set(queueActionsInFlight.current));
      setError("");
      setSuccess("");
      let encounter = item;
      if (item.status === "WAITING") {
        encounter = await claimDoctorEncounter(item.queueEntryId);
        verifyTransition(encounter, item, "CLAIMED");
        const claimed = encounter;
        setQueue((current) => current.map((row) => row.queueEntryId === item.queueEntryId ? claimed : row));
      }
      if (encounter.status === "CLAIMED") {
        encounter = await startDoctorConsultation(item.queueEntryId);
        verifyTransition(encounter, item, "IN_CONSULTATION");
        const started = encounter;
        setQueue((current) => current.map((row) => row.queueEntryId === item.queueEntryId ? started : row));
      }
      await open(encounter);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the assigned consultation.");
      await refresh().catch(() => undefined);
    } finally {
      if (queueActionsInFlight.current.delete(item.queueEntryId)) {
        setPendingQueueActions(new Set(queueActionsInFlight.current));
      }
      encounterNavigationPending.current = false;
    }
  }

  function verifyTransition(updated: DoctorOpdQueueItem, original: DoctorOpdQueueItem, status: DoctorOpdQueueItem["status"]) {
    if (updated?.queueEntryId !== original.queueEntryId || updated.patientVisitId !== original.patientVisitId || updated.status !== status) {
      throw new Error("The server could not confirm the encounter transition. Review the refreshed queue.");
    }
  }

  async function backToQueue() {
    if (queueActionsInFlight.current.size || encounterNavigationPending.current) return;
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      if (queueActionsInFlight.current.size) return;
      setSelected(null);
      setConsultation(null);
      setDraft(blankDraft);
      setAddendumText("");
      setOrderDraftActive(false);
      setError("");
      setSuccess("");
      requestAnimationFrame(() => queueSearchInput.current?.focus({ preventScroll: true }));
    } finally {
      encounterNavigationPending.current = false;
    }
  }

  async function action(
    queueEntryId: number,
    run: (id: number) => Promise<DoctorOpdQueueItem>,
    done: string,
  ) {
    if (!Number.isSafeInteger(queueEntryId) || queueEntryId < 1) {
      setError("This encounter has an invalid queue ID. Refresh the queue and try again.");
      setSuccess("");
      return;
    }
    if (queueActionsInFlight.current.has(queueEntryId)) return;

    queueActionsInFlight.current.add(queueEntryId);
    setPendingQueueActions((current) => new Set(current).add(queueEntryId));
    setError("");
    setSuccess("");
    try {
      const updated = await run(queueEntryId);
      setQueue((current) =>
        current.map((item) =>
          item.queueEntryId === queueEntryId ? updated : item,
        ),
      );
      setSelected((current) =>
        current?.queueEntryId === queueEntryId ? updated : current,
      );
      setSuccess(done);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Encounter update failed.",
      );
      await refresh().catch(() => undefined);
    } finally {
      queueActionsInFlight.current.delete(queueEntryId);
      setPendingQueueActions((current) => {
        const next = new Set(current);
        next.delete(queueEntryId);
        return next;
      });
    }
  }
  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy || queueActionsInFlight.current.size || !consultation
      || !["IN_CONSULTATION", "ON_HOLD"].includes(selected.status)) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveConsultationDraft(selected.queueEntryId, draft);
      setConsultation(saved);
      setDraft(consultationDraft(saved));
      setSuccess("Consultation draft saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save draft.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function sign() {
    if (!reviewing || !selected || !consultation || selected.status !== "IN_CONSULTATION" || !draft.diagnosis.trim()
      || busy || signInFlight.current || queueActionsInFlight.current.size || orderDraftActive) return;
    signInFlight.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveConsultationDraft(selected.queueEntryId, draft);
      setConsultation(saved);
      setDraft(consultationDraft(saved));
      const signed = await signConsultation(selected.queueEntryId);
      if (signed.consultationStatus !== "SIGNED" || signed.queueEntryId !== selected.queueEntryId
        || signed.patientVisitId !== selected.patientVisitId) throw new Error("The server could not confirm signing. Reopen the encounter to verify its status.");
      setConsultation(signed);
      setReviewing(false);
      setSelected(current => current?.queueEntryId === selected.queueEntryId
        ? { ...current, status: "CONSULTATION_SIGNED" } : current);
      setQueue(current => current.map(item => item.queueEntryId === selected.queueEntryId
        ? { ...item, status: "CONSULTATION_SIGNED" } : item));
      const completion = selected.encounterType === "FOLLOW_UP"
        ? "Consultation signed; the linked follow-up is complete."
        : "Consultation signed.";
      setSuccess(signed.checkoutStatus === "PENDING" ? `${completion} Checkout can now review the encounter.` : completion);
      await refresh().catch(() => setError("Consultation signed. The queue could not refresh."));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign consultation.",
      );
    } finally {
      signInFlight.current = false;
      setBusy(false);
    }
  }
  async function submitAddendum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !addendumText.trim()) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const saved = await addConsultationAddendum(
        selected.queueEntryId,
        addendumText.trim(),
      );
      setAddenda((current) => [...current, saved]);
      setAddendumText("");
      setSuccess("Auditable addendum recorded.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save addendum.",
      );
    } finally {
      setBusy(false);
    }
  }
  function renderClinicalField([key, label, placeholder]: readonly [keyof ConsultationDraft, string, string]) {
    return <label key={key} className={key === "diagnosis" ? "doctor-diagnosis-field" : undefined}>
      <span className="doctor-record-field-label">{label}
        {key === "diagnosis" && <span className="doctor-sign-requirement">Required to sign</span>}
        {key === "chiefComplaints" && <span id="doctor-complaint-count" className="doctor-complaint-count">
          {draft.chiefComplaints.length} / {presentingComplaintsLimit}
        </span>}
      </span>
      <textarea name={key} rows={2} placeholder={placeholder}
        maxLength={key === "chiefComplaints" ? presentingComplaintsLimit : 20000}
        aria-describedby={key === "chiefComplaints" ? "doctor-complaint-count" : undefined} value={draft[key]}
        onChange={(event) => updateDraft(key, event.target.value)}
        disabled={busy || !selected || !["IN_CONSULTATION", "ON_HOLD"].includes(selected.status)} />
    </label>;
  }

  function updateDraft(key: keyof ConsultationDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  const query = queueSearch.trim().toLowerCase();
  const visibleQueue = queue.filter(item => {
    const statusMatches = queueFilter === "active" ? item.status !== "CONSULTATION_SIGNED" : item.status === queueFilter;
    return statusMatches && `${item.patientName} ${item.patientId} ${item.patientVisitId}`.toLowerCase().includes(query);
  });

  const notice = <>
    {error && <p className="doctor-opd-error" role="alert">{error}</p>}
    {success && <p className="doctor-opd-success" role="status">{success}</p>}
  </>;

  if (!selected) return (
    <section className="doctor-opd doctor-opd-overview" aria-label="Consultation queue">
      {notice}
      {queueAvailable && <dl className="doctor-queue-counts" aria-label="Assigned queue totals">
        <div><dt>Waiting</dt><dd>{queue.filter((item) => item.status === "WAITING").length}</dd></div>
        <div><dt>In consultation</dt><dd>{queue.filter((item) => item.status === "IN_CONSULTATION").length}</dd></div>
        {todaysVisits !== null && <div><dt>Today's visits</dt><dd>{todaysVisits}</dd></div>}
      </dl>}
      <section className="doctor-opd-queue" aria-label="Assigned Doctor queue">
        <div className="doctor-queue-toolbar">
          <label>Search patients<input ref={queueSearchInput} type="search" value={queueSearch}
            onChange={(event) => setQueueSearch(event.target.value)} placeholder="Name, patient ID or visit ID" /></label>
          <label>Status<select value={queueFilter} onChange={(event) => setQueueFilter(event.target.value)}>
            <option value="active">Active encounters</option>
            {Object.entries(queueStatuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
          </select></label>
          <nav className="workspace-section-nav" aria-label="Consultation views">
            <button type="button" aria-current="page" aria-pressed="true">Assigned queue</button>
            <button type="button" aria-pressed="false" disabled={pendingQueueActions.size > 0} onClick={onOpenTodaysVisits}>Today's visits</button>
          </nav>
          <button type="button" className="button-secondary" disabled={loading || refreshing || pendingQueueActions.size > 0} onClick={() => {
            setError("");
            setTodaysVisits(null);
            setCountRevision((current) => current + 1);
            void refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Queue refresh failed."));
          }}>{refreshing ? "Refreshing..." : "Refresh"}</button>
        </div>
        {loading ? <p className="doctor-opd-state" role="status">Loading your queue...</p>
          : !queueAvailable ? <p className="doctor-opd-state">Queue unavailable. Select Refresh to retry.</p>
          : visibleQueue.length === 0 ? <p className="doctor-opd-state">No encounters match this view.</p>
          : <table className="doctor-opd-queue-list" aria-label="Assigned encounters">
            <thead><tr>{["Patient", "Visit ID", "Check-in", "Waiting", "Priority", "Status", "Action"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{visibleQueue.map((item) => <tr key={item.queueEntryId} className={item.emergencyPriority ? "is-emergency" : undefined}>
              <th scope="row"><PatientIdentity item={item} /></th>
              <td data-label="Visit ID">#{item.patientVisitId}</td>
              <td data-label="Check-in">{formatClinicCheckIn(item.checkedInAt)}</td>
              <td data-label="Waiting">{item.status === "WAITING" ? formatQueueElapsed(item.waitingSeconds) : "—"}</td>
              <td data-label="Priority">{item.emergencyPriority ? <span className="doctor-opd-priority">Emergency</span> : "Routine"}</td>
              <td data-label="Status"><span className={`doctor-opd-status ${item.status.toLowerCase().replaceAll("_", "-")}`}>{queueStatuses[item.status] ?? "Unavailable"}</span></td>
              <td data-label="Action">{Object.hasOwn(queueStatuses, item.status) && <button type="button" className="open-workspace button-secondary"
                disabled={refreshing || pendingQueueActions.size > 0} onClick={() => void enter(item)}>
                {pendingQueueActions.has(item.queueEntryId) ? "Opening..." : item.status === "WAITING" ? "Start consultation"
                  : item.status === "CONSULTATION_SIGNED" ? "View consultation" : "Continue consultation"}
              </button>}</td>
            </tr>)}</tbody>
          </table>}
      </section>
    </section>
  );

  const canSave = consultation && consultation.consultationStatus !== "SIGNED" && ["IN_CONSULTATION", "ON_HOLD"].includes(selected.status);
  const reportedComplaints = consultation?.queueEntryId === selected.queueEntryId
    && consultation.patientVisitId === selected.patientVisitId ? consultation.patientReportedComplaints : undefined;
  const actionPending = busy || pendingQueueActions.size > 0;
  return (
    <section className="doctor-opd doctor-opd-focused" aria-label="Encounter workspace">
      <div className="doctor-opd-workspace">
        <header className="doctor-opd-workspace-header">
          <PatientIdentity item={selected} headingRef={encounterHeading} />
          <div className="doctor-patient-status">
            <span className={`doctor-opd-status ${selected.status.toLowerCase().replaceAll("_", "-")}`}>{queueStatuses[selected.status]}</span>
            {selected.emergencyPriority && <span className="doctor-opd-priority">Emergency priority</span>}
            {selected.status === "IN_CONSULTATION" && <button type="button" className="button-secondary" disabled={actionPending}
              onClick={() => void action(selected.queueEntryId, holdDoctorConsultation, "Consultation placed on hold.")}>Hold</button>}
            {selected.status === "ON_HOLD" && <button type="button" className="button-secondary" disabled={actionPending}
              onClick={() => void action(selected.queueEntryId, resumeDoctorConsultation, "Consultation resumed.")}>Resume</button>}
          </div>
        </header>
        <div className="doctor-opd-scroll">
          <ConsultationVitals intake={intake?.intake} />
          {intake?.intake.allergies?.trim() && <p className="doctor-opd-emergency-note"><strong>Allergies</strong> {intake.intake.allergies}</p>}
          {notice}
          {contextUnavailable.length > 0 && <p className="doctor-opd-error" role="alert">{contextUnavailable.join(", ")} unavailable. Reopen the encounter to retry.</p>}
              {selected.encounterType === "FOLLOW_UP" && (
                <aside className="doctor-opd-follow-up-context" role="status">
                  <strong>Follow-up #{selected.followUpId}</strong>
                  <span>
                    Scheduled {selected.followUpDate || "date unavailable"} ·{" "}
                    {selected.followUpStatus || "SCHEDULED"}
                  </span>
                  <small>
                    Reception check-in keeps the appointment scheduled. It moves
                    to in progress when you start this consultation and
                    completes when you sign.
                  </small>
                </aside>
              )}
              {selected.emergencyNote && (
                <p className="doctor-opd-emergency-note">
                  Reception note: {selected.emergencyNote}
                </p>
              )}
              <div className="doctor-opd-columns">
                <div className="doctor-opd-documentation">
                  <div className="doctor-opd-context-bar">
                    <nav className="workspace-section-nav" aria-label="Encounter sections">
                      {Object.entries(workspaceSections).map(([key, label]) => (
                        <button key={key} ref={key === "orders" ? ordersTab : undefined} type="button" aria-pressed={workspaceSection === key}
                          onClick={() => setWorkspaceSection(key as keyof typeof workspaceSections)}>{label}</button>
                      ))}
                    </nav>
                  </div>
              <div className="workspace-clinical-context" hidden={workspaceSection !== "context"}>
              <details className="doctor-opd-panel" open>
                <summary>Nursing handoff</summary>
                {intake ? (
                  <>
                    <p className="doctor-opd-nurse-meta">
                      {intake.nurseName} (Staff #{intake.nurseStaffId}) ·
                      handed off {formatClinicCheckIn(intake.handoffAt)}
                    </p>
                    <p className="doctor-opd-nurse-meta">Height {withUnit(intake.intake.heightCm, "cm")} &middot; BMI {display(intake.intake.bmi)}</p>
                    <div className="doctor-opd-clinical-text">
                      <h4>Allergies</h4>
                      <p>{display(intake.intake.allergies)}</p>
                      <h4>Medication reconciliation</h4>
                      <p>{display(intake.intake.medicationReconciliation)}</p>
                      <h4>Nursing notes</h4>
                      <p>{display(intake.intake.nursingNotes)}</p>
                    </div>
                  </>
                ) : (
                  <p role="status">{busy ? "Loading signed nursing handoff…" : "Signed nursing handoff unavailable."}</p>
                )}
              </details>
              <details className="doctor-opd-panel" id="doctor-relevant-history">
                <summary>
                  Relevant patient history (up to 20 prior clinical visits)
                </summary>
                {contextUnavailable.includes("Patient history") ? <p>Patient history unavailable.</p> : history.length === 0 ? (
                  <p>{busy ? "Loading patient history..." : "No prior clinical history was found for this patient."}</p>
                ) : (
                  history.map((item) => (
                    <article
                      className="doctor-opd-history-item"
                      key={item.visitId}
                    >
                      <strong>{item.visitDate || "Prior visit"}</strong>
                      {item.chiefComplaints && (
                        <p>
                          <b>Complaints:</b> {item.chiefComplaints}
                        </p>
                      )}
                      {item.presentIllness && (
                        <p>
                          <b>History:</b> {item.presentIllness}
                        </p>
                      )}
                      {([
                        ["General examination", item.generalExamination],
                        ["Heart examination", item.heartExamination],
                        ["Lungs examination", item.lungsExamination],
                        ["Abdominal examination", item.abdomenExamination],
                      ] as const).map(([label, value]) => value && <p key={label}><b>{label}:</b> {value}</p>)}
                      {item.diagnosis && (
                        <p>
                          <b>Diagnosis:</b> {item.diagnosis}
                        </p>
                      )}
                      {item.treatmentPlan && (
                        <p>
                          <b>Plan:</b> {item.treatmentPlan}
                        </p>
                      )}
                      {(item.temperatureC ||
                        item.pulseRate ||
                        item.oxygenSaturation ||
                        item.bpSystolic) && (
                        <p>
                          <b>Vitals:</b> {item.temperatureC ?? "—"} &deg;F ·{" "}
                          {item.pulseRate ?? "—"} bpm · SpO₂{" "}
                          {item.oxygenSaturation ?? "—"}% · BP{" "}
                          {item.bpSystolic ?? "—"}/{item.bpDiastolic ?? "—"}
                        </p>
                      )}
                    </article>
                  ))
                )}
              </details>
              </div>
              <section className="doctor-opd-panel consultation-form-panel" hidden={workspaceSection !== "record"}>
                {!consultation ? (
                  <p role="status">{busy ? "Loading consultation…" : "Consultation unavailable. Reopen the encounter to try again."}</p>
                ) : consultation.consultationStatus === "SIGNED" ? (
                  <>
                    <div className="doctor-opd-signed-grid">
                      {(
                        [
                          [
                            "Presenting complaints",
                            consultation.chiefComplaints,
                          ],
                          [
                            "History of present illness",
                            consultation.presentIllness,
                          ],
                          [
                            "General examination",
                            consultation.generalExamination,
                          ],
                          ["Heart examination", consultation.heartExamination],
                          ["Lungs examination", consultation.lungsExamination],
                          [
                            "Abdomen examination",
                            consultation.abdomenExamination,
                          ],
                          [
                            "Rectal examination",
                            consultation.rectalExamination,
                          ],
                          ["Diagnosis", consultation.diagnosis],
                          ["Assessment", consultation.assessment],
                          ["Treatment plan", consultation.treatmentPlan],
                          ["Doctor notes", consultation.doctorNotes],
                        ] as const
                      ).map(([label, value]) => (
                        <div key={label}>
                          <strong>{label}</strong>
                          <p>{display(value)}</p>
                        </div>
                      ))}
                    </div>
                    <p className="doctor-opd-nurse-meta">
                      Signed{" "}
                      {consultation.signedAt
                        ? formatClinicCheckIn(consultation.signedAt)
                        : ""}
                      . The signed record is read-only.
                    </p>
                    <button type="button" className="button-secondary" onClick={() => onOpenVisit(selected.patientVisitId)}>
                      Open visit and plan follow-up
                    </button>
                    <div className="doctor-opd-addenda">
                      <h4>Auditable addenda</h4>
                      {addenda.map((item) => (
                        <article key={item.id}>
                          <small>
                            {formatClinicCheckIn(item.createdAt)} · Doctor
                            #{item.doctorId}
                          </small>
                          <p>{item.text}</p>
                        </article>
                      ))}
                      <form onSubmit={(event) => void submitAddendum(event)}>
                        <label>
                          Add a correction or clarification
                          <textarea
                            value={addendumText}
                            onChange={(event) =>
                              setAddendumText(event.target.value)
                            }
                            maxLength={20000}
                            rows={3}
                            required
                          />
                        </label>
                        <button
                          type="submit"
                          className="button-secondary"
                          disabled={busy || !addendumText.trim()}
                        >
                          Addendum
                        </button>
                      </form>
                    </div>
                  </>
                ) : (
                  <form id="doctor-consultation-form" onSubmit={(event) => void saveDraft(event)}>
                    <div className="doctor-record-layout">
                      <section className="doctor-record-section" aria-labelledby="doctor-history-exam">
                        <header className="doctor-record-heading">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                            <path d="M8 5H6a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V7a2 2 0 0 0-2-2h-2M8 11h8M8 15h8" />
                            <rect x="8" y="3" width="8" height="4" rx="1" />
                          </svg>
                          <div><h3 id="doctor-history-exam">History &amp; Examination</h3>
                            <p>Symptoms, clinical history, and examination findings</p></div>
                        </header>
                        <div className="doctor-opd-form-grid">
                          {([
                            ["chiefComplaints", "Presenting complaints", "Describe the symptoms or reason for this visit"],
                            ["presentIllness", "History of present illness", "Summarize onset, course, and relevant symptoms"],
                            ["generalExamination", "General examination", "Document relevant examination findings"],
                          ] as const).map(renderClinicalField)}
                        </div>
                        <details className="doctor-optional-exams">
                          <summary>Optional system examinations</summary>
                          <div className="doctor-opd-form-grid">
                            {([
                              ["heartExamination", "Heart examination", "Document cardiovascular findings"],
                              ["lungsExamination", "Lungs examination", "Document respiratory findings"],
                              ["abdomenExamination", "Abdominal examination", "Document abdominal findings"],
                              ["rectalExamination", "Rectal examination", "Document findings if examined"],
                            ] as const).map(renderClinicalField)}
                          </div>
                        </details>
                      </section>
                      <section className="doctor-record-section" aria-labelledby="doctor-diagnosis-treatment">
                        <header className="doctor-record-heading">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                            <rect x="3" y="6" width="18" height="15" rx="2" />
                            <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m-4 4v7m-3.5-3.5h7" />
                          </svg>
                          <div><h3 id="doctor-diagnosis-treatment">Diagnosis &amp; Treatment</h3>
                            <p>Clinical impression and plan of care</p></div>
                        </header>
                        <div className="doctor-opd-form-grid">
                          {([
                            ["diagnosis", "Diagnosis", "Enter the working or confirmed diagnosis"],
                            ["assessment", "Assessment", "Summarize your clinical impression"],
                            ["treatmentPlan", "Treatment plan", "Document treatment, advice, and follow-up"],
                          ] as const).map(renderClinicalField)}
                        </div>
                        <button type="button" className="doctor-orders-shortcut" onClick={() => {
                          setWorkspaceSection("orders");
                          ordersTab.current?.focus();
                        }}>Open clinical orders <span aria-hidden="true">&rarr;</span></button>
                      </section>
                      <div className="doctor-opd-form-grid doctor-record-notes">
                        {renderClinicalField(["doctorNotes", "Doctor notes", "Add any other relevant clinical notes"])}
                      </div>
                    </div>
                    {orderDraftActive && <p role="status">Save or clear pending clinical order edits before signing.</p>}
                  </form>
                )}
              </section>
              <section className="doctor-opd-panel" hidden={workspaceSection !== "orders"}>
                <ClinicalOrdersPanel
                  key={selected.queueEntryId}
                  queueEntryId={selected.queueEntryId}
                  encounterStatus={selected.status}
                  checkoutStatus={consultation?.checkoutStatus}
                  patientName={selected.patientName}
                  patientId={selected.patientId}
                  onDraftActivity={setOrderDraftActive}
                />
              </section>
                </div>
                <aside className="doctor-opd-panel doctor-patient-context" aria-label="Patient context">
                  <div>
                    <h3 id="doctor-patient-reported-complaints">Patient-reported complaints</h3>
                    {reportedComplaints?.trim() ? (
                      <div className="doctor-reported-complaints" role="region" aria-labelledby="doctor-patient-reported-complaints" tabIndex={0}>
                        <p>{reportedComplaints}</p>
                      </div>
                    ) : <p>{reportedComplaints !== undefined ? "Not recorded"
                      : !consultation && busy ? "Loading patient-reported complaints…" : "Patient-reported complaints unavailable."}</p>}
                  </div>
                  <div>
                    <h3>Nursing handoff</h3>
                    {intake ? <>
                      <p>{intake.nurseName} &middot; {formatClinicCheckIn(intake.handoffAt)}</p>
                      <p>{intake.intake.nursingNotes?.trim() || "No nursing notes recorded."}</p>
                      <p><strong>Allergies</strong> {display(intake.intake.allergies)}</p>
                    </> : <p>{busy ? "Loading nursing handoff..." : "Nursing handoff unavailable."}</p>}
                  </div>
                  <button type="button" className="button-secondary" onClick={() => {
                    setWorkspaceSection("context");
                    requestAnimationFrame(() => {
                      const historyPanel = document.getElementById("doctor-relevant-history");
                      if (historyPanel instanceof HTMLDetailsElement) historyPanel.open = true;
                      historyPanel?.querySelector("summary")?.focus();
                    });
                  }}>View patient history</button>
                  <PatientEducationPanel />
                </aside>
              </div>
        </div>
        <div className="doctor-opd-form-actions" aria-label="Consultation actions">
          <button type="button" className="button-secondary" onClick={backToQueue} disabled={actionPending}>Back to queue</button>
          <span className={`doctor-draft-status${dirty ? " workspace-draft-state" : ""}`} role="status">{dirty ? "Unsaved changes" : success === "Consultation draft saved." ? "Draft saved" : ""}</span>
          {canSave && <>
            <button type="submit" form="doctor-consultation-form" className="button-secondary" disabled={actionPending}>{workspaceSection === "orders" ? "Save consultation draft" : "Save draft"}</button>
            <button type="button" className="button-primary" onClick={() => { setError(""); setReviewing(true); }}
              disabled={actionPending || orderDraftActive || selected.status !== "IN_CONSULTATION" || !draft.diagnosis.trim()}>Review &amp; sign</button>
          </>}
        </div>
        {reviewing && <ConsultationReview key={selected.queueEntryId} encounter={selected} draft={draft}
          vitals={intake?.intake ? <ConsultationVitals intake={intake.intake} /> : null} allergies={intake?.intake.allergies}
          busy={busy} error={error} onDismiss={() => setReviewing(false)} onConfirm={() => void sign()} />}
      </div>
    </section>
  );
}
export default DoctorOpdWorkspace;
