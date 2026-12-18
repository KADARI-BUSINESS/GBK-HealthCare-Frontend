import { formatClinicCheckIn, formatQueueElapsed } from "./staff/queueTime";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode, Ref } from "react";
import {
  addConsultationAddendum,
  claimDoctorEncounter,
  getConsultation,
  getConsultationAddenda,
  getDoctorNursingIntake,
  getDoctorOpdQueue,
  getDoctorQueueSummary,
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
import { SignedConsultationPrint } from "./ClinicalPrints";
import type { QueueSummary } from "../api/demoReadiness";
import PatientEducationPanel from "./anatomy/PatientEducationPanel";
import ClinicalOrdersPanel, { type OrderDraftBlocker } from "./ClinicalOrdersPanel";
import ConsultationReview, { type ReviewedOrders } from "./ConsultationReview";
import { verifyConsultationReview, nextFollowUpState, requireNotesToken } from "../api/clinicalWorkflow";
import ConsultationDialog from "./ConsultationDialog";
import NextFollowUpPlan from "./NextFollowUpPlan";
import { emptyFollowUpPlan, followUpPlanError, scheduleNextFollowUp, getVisitFollowUps, type FollowUpPlan, type ScheduledFollowUp } from "../api/nextFollowUp";
import { clinicCalendarDate, formatClinicDate } from "./common/clinicCalendarDate";
import { notifyDashboardStatsChanged } from "../dashboardStatsCache";
import { useClinicalDraftGuard, type ClinicalLeaveGuard } from "./common/useClinicalDraftGuard";
import "./DoctorOpdWorkspace.css";
import "./DoctorExperience.css";
import "./SignatureConsultation.css";

type ConsultationTab = "notes" | "prescriptions" | "tests" | "followup";
const consultationTabs: readonly { id: ConsultationTab; label: string; icon: string }[] = [
  { id: "notes", label: "Clinical notes", icon: "record" },
  { id: "prescriptions", label: "Prescription", icon: "pill" },
  { id: "tests", label: "Tests & referrals", icon: "lab" },
  { id: "followup", label: "Follow-up", icon: "history" },
];
const presentingComplaintsLimit = 1000;
const commonComplaints = ["Fever", "Cold", "Cough", "Headache", "Diabetes follow-up", "Hypertension follow-up"] as const;

function appendComplaint(current: string, complaint: string) {
  if (current.split(/[,;\n]/).some(part => part.trim().toLowerCase() === complaint.toLowerCase())) return current;
  const next = current.trim() ? `${current.trimEnd()}, ${complaint}` : complaint;
  return next.length <= presentingComplaintsLimit ? next : current;
}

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
  WAITING: "Waiting", CLAIMED: "In consultation", IN_CONSULTATION: "In consultation",
  ON_HOLD: "In consultation", CONSULTATION_SIGNED: "Awaiting checkout",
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
      <small>{headingRef ? <>{item.patientAge != null ? `${item.patientAge} yrs` : "Age not recorded"}{item.patientGender && <> &middot; {item.patientGender}</>}</> : <>Patient #{item.patientId}{item.patientAge != null && <> &middot; {item.patientAge} yrs</>}{item.patientGender && <> &middot; {item.patientGender}</>}</>}</small>
    </div>
  </div>;
}

const consultationIconPaths: Record<string, string> = {"record": "M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 11h8 M8 15h8", "person": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a8 8 0 0 1 16 0v2", "exam": "M4 3v6a5 5 0 0 0 10 0V3 M2 3h4 M12 3h4 M9 14v2a5 5 0 0 0 10 0v-3 M19 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4", "diagnosis": "M9 5H5v16h14V5h-4 M9 3h6v4H9z M12 10v7 M8.5 13.5h7", "pill": "M5 19a5 5 0 0 1 0-7l7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7 0z M9 9l6 6", "heart": "M20.8 8.6c0-5-6-6-8.8-2.2C9.2 2.6 3.2 3.6 3.2 8.6 3.2 13 12 20 12 20s8.8-7 8.8-11.4z", "bp": "M3 12h5l2-5 4 10 2-5h5 M3 8C3 3 9 2 12 6c3-4 9-3 9 2 M5 16l7 6 7-6", "temp": "M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z M12 10v7", "lungs": "M12 3v9 M10 8C6 3 3 10 3 17c0 4 7 4 7 0V8 M14 8c4-5 7 2 7 9 0 4-7 4-7 0V8", "air": "M3 8h13a3 3 0 1 0-3-3 M3 12h17a2 2 0 1 1-2 2 M3 16h9a3 3 0 1 1-3 3", "weight": "M4 4h16v16H4z M8 10a4 4 0 0 1 8 0 M12 10l2-3", "lab": "M9 3h6 M10 3v7L4 20h16l-6-10V3 M7 15h10", "shield": "M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M12 8v6 M9 11h6", "history": "M4 12a8 8 0 1 0 2-6 M4 4v5h5 M12 7v5l3 2", "pause": "M9 5v14 M15 5v14", "save": "M4 4h13l3 3v13H4z M8 4v6h8V4 M8 20v-6h8v6", "sign": "M4 20h16 M6 15l10-10 3 3-10 10H6z", "back": "M20 12H4 M10 6l-6 6 6 6", "bolt": "M13 2L5 14h6l-1 8 9-13h-7z"};
function ConsultationIcon({ name }: { name: string }) {
  return <span className="doctor-premium-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={consultationIconPaths[name]} /></svg></span>;
}

function ConsultationVitals({ intake, compact = false }: { intake: NursingIntake["intake"] | undefined; compact?: boolean }) {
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
  const origin = intake?.sharedVitalsOrigin;
  const recorded = measurements.filter(([, value]) => value !== "Not recorded");
  const missing = measurements.filter(([, value]) => value === "Not recorded");
  return <>
    {origin && <p className="doctor-opd-nurse-meta" role="note">
      <strong>Shared nursing vitals</strong> · Original visit #{origin.visitId} · Original intake signed {formatClinicCheckIn(origin.signedAt)}
      {" · Staff #"}{origin.nurseStaffId}. Not newly measured at this handoff.
    </p>}
    {compact ? <section className="doctor-experience-vitals" aria-label="Nursing vital signs">
      <div className="doctor-experience-vitals-main">
        <strong>Vitals</strong>
        {recorded.length ? <dl>{recorded.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          : <span>{intake ? "No measurements recorded" : "Nursing measurements unavailable"}</span>}
      </div>
      {intake && missing.length > 0 && <details><summary>{missing.length} not recorded</summary><p>{missing.map(([label]) => label).join(" · ")}</p></details>}
    </section> : <dl className="doctor-opd-vitals" aria-label="Nursing vital signs; dash means not recorded">
    {measurements.map(([label, value], index) => <div key={label}><ConsultationIcon name={["bp", "heart", "temp", "lungs", "air", "weight"][index]} /><div className="doctor-vital-text"><dt>{label}</dt><dd>{value === "Not recorded" ? <span aria-label="Not recorded" title="Not recorded">—</span> : value}</dd></div></div>)}
  </dl>}</>;
}

const activeConsultationStatuses: DoctorOpdQueueItem["status"][] = ["CLAIMED", "IN_CONSULTATION", "ON_HOLD"];

// Preserve the exact existing Overview drill-downs, while normal queue
// navigation presents three status groups.
function normalizeQueueFilter(filter: string): string {
  if (["progress", "ON_HOLD", "CLAIMED", "IN_CONSULTATION"].includes(filter)) return filter;
  if (filter === "unfinished") return "consulting";
  if (["active", "emergency", "WAITING", "CONSULTATION_SIGNED", "consulting"].includes(filter)) return filter;
  return "active";
}

const queueGroups = [
  { filter: "WAITING", label: "Waiting" },
  { filter: "consulting", label: "In consultation" },
  { filter: "CONSULTATION_SIGNED", label: "Awaiting checkout" },
] as const;

function consultationDraft(consultation: DoctorConsultation): ConsultationDraft {
  const draft = { ...blankDraft };
  for (const key of Object.keys(draft) as (keyof ConsultationDraft)[]) draft[key] = consultation[key] ?? "";
  return draft;
}

export type OverviewQueueTarget = { filter: string } | { queueEntryId: number; patientVisitId: number; expectedStatus: DoctorOpdQueueItem["status"] };

function DoctorOpdWorkspace({ active, leaveGuard, onOpenVisit, onOpenTodaysVisits, overviewTarget, onOverviewTargetHandled }: {
  active: boolean;
  overviewTarget?: OverviewQueueTarget | null;
  onOverviewTargetHandled?: () => void;
  leaveGuard: ClinicalLeaveGuard;
  onOpenVisit: (id: number) => void;
  onOpenTodaysVisits: () => void;
}) {
  const [queueFilter, setQueueFilter] = useState("active");
  const [queueSearch, setQueueSearch] = useState("");
  const [queue, setQueue] = useState<DoctorOpdQueueItem[]>([]);
  const queueSearchInput = useRef<HTMLInputElement>(null);
  const encounterHeading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<DoctorOpdQueueItem | null>(null);
  const [consultationTab, setConsultationTab] = useState<ConsultationTab>("notes");
  const [consultation, setConsultation] = useState<DoctorConsultation | null>(
    null,
  );
  const [draft, setDraft] = useState<ConsultationDraft>(blankDraft);
  const [orderBlocker, setOrderBlocker] = useState<OrderDraftBlocker | null>(null);
  const orderDraftActive = orderBlocker !== null;
  const [contextUnavailable, setContextUnavailable] = useState<string[]>([]);
  const [intake, setIntake] = useState<NursingIntake | null>(null);
  const [history, setHistory] = useState<HistoricalVisit[]>([]);
  const [addenda, setAddenda] = useState<ConsultationAddendum[]>([]);
  const [addendumText, setAddendumText] = useState("");
  const [todaysVisits, setTodaysVisits] = useState<number | null>(null);
  const [countRevision, setCountRevision] = useState(0);
  const [summaryState, setSummaryState] = useState<{ active: boolean; revision: number; value: QueueSummary | null }>({ active, revision: countRevision, value: null });
  const summaryMatches = summaryState.active === active && summaryState.revision === countRevision;
  if (!summaryMatches) {
    setSummaryState({ active, revision: countRevision, value: null });
  }
  const queueSummary = active && summaryMatches ? summaryState.value : null;
  const [queueAvailable, setQueueAvailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [orderRefreshRevision, setOrderRefreshRevision] = useState(0);
  const [reviewRevision, setReviewRevision] = useState(0);
  const [completionNotice, setCompletionNotice] = useState<{ encounter: DoctorOpdQueueItem; signed: DoctorConsultation; hasPrescription: boolean } | null>(null);
  const [followUpPlan, setFollowUpPlan] = useState<FollowUpPlan>(emptyFollowUpPlan);
  const [scheduledFollowUp, setScheduledFollowUp] = useState<ScheduledFollowUp | null>(null);
  const [followUpError, setFollowUpError] = useState("");
  const [followUpReadBlock, setFollowUpReadBlock] = useState("");
  const [showCompletedPlanner, setShowCompletedPlanner] = useState(false);
  const followUpInFlight = useRef(false);
  const workspaceScroll = useRef<HTMLDivElement>(null);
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
  const overviewActive = useRef(active);
  useEffect(() => { overviewActive.current = active; return () => { overviewActive.current = false; }; }, [active]);
  const overviewHandler = useRef<(items: DoctorOpdQueueItem[]) => Promise<void>>(async () => {});
  const overviewFailure = useRef<() => void>(() => {});
  const dirty = Boolean(addendumText.trim()) || orderDraftActive || (followUpPlan.enabled && !scheduledFollowUp) || Boolean(
    consultation && (Object.keys(draft) as (keyof ConsultationDraft)[]).some((key) => draft[key] !== (consultation[key] ?? "")),
  );
  useClinicalDraftGuard(dirty, busy || pendingQueueActions.size > 0, leaveGuard);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void getDoctorQueueSummary(controller.signal).then(summary => {
      if (!controller.signal.aborted) setSummaryState(current =>
        current.active === active && current.revision === countRevision
          ? { ...current, value: summary } : current);
    }).catch(() => {
      if (!controller.signal.aborted) setSummaryState(current =>
        current.active === active && current.revision === countRevision
          ? { ...current, value: null } : current);
    });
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
    setLoading(true);
    const request = getDoctorOpdQueue();
    queueRequest.current = request;
    request
      .then((items) => {
        if (!Array.isArray(items)) throw new Error("The server returned an unexpected Doctor queue.");
        if (alive) {
          setQueue(items);
          setQueueAvailable(true);
          void overviewHandler.current(items);
        }
      })
      .catch((cause) => {
        if (alive) {
          setQueueAvailable(false);
          overviewFailure.current();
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

  function resetNextFollowUp() {
    setFollowUpPlan(emptyFollowUpPlan);
    setScheduledFollowUp(null);
    setFollowUpError("");
    setFollowUpReadBlock("");
    setShowCompletedPlanner(false);
  }

  async function open(item: DoctorOpdQueueItem) {
    setConsultationTab("notes");
    resetNextFollowUp();
    setCompletionNotice(null);
    setSelected(item);
    setOrderBlocker(null);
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
      if (consult.value.queueEntryId !== item.queueEntryId || consult.value.patientVisitId !== item.patientVisitId)
        throw new Error("Clinical record could not be verified for this visit.");
      setConsultation(consult.value);
      setDraft(consultationDraft(consult.value));
      if (consult.value.consultationStatus === "SIGNED") {
        await loadSignedFollowUp(item.patientVisitId, item.patientId);
      }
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
  async function enter(item: DoctorOpdQueueItem, fromOverview = false) {
    if (busy || refreshing || queueActionsInFlight.current.size || encounterNavigationPending.current) return;
    if (!Object.hasOwn(queueStatuses, item.status)) return;
    if (!Number.isSafeInteger(item.queueEntryId) || item.queueEntryId < 1) {
      setError("This encounter has an invalid queue ID. Refresh the queue and try again.");
      return;
    }
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      if ((fromOverview && !overviewActive.current) || busy || refreshing || queueActionsInFlight.current.size) return;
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
    if (queueActionsInFlight.current.size || encounterNavigationPending.current) return false;
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return false;
      if (queueActionsInFlight.current.size) return false;
      resetNextFollowUp();
      setCompletionNotice(null);
      setSelected(null);
      setConsultation(null);
      setDraft(blankDraft);
      setAddendumText("");
      setOrderBlocker(null);
      setError("");
      setSuccess("");
      requestAnimationFrame(() => queueSearchInput.current?.focus({ preventScroll: true }));
      return true;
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
      const saved = await saveConsultationDraft(selected.queueEntryId, draft, consultation.notesToken);
      if (saved.queueEntryId !== selected.queueEntryId || saved.patientVisitId !== selected.patientVisitId
          || saved.consultationStatus !== "DRAFT") throw new Error("Saved draft could not be verified. Reopen the encounter before continuing.");
      requireNotesToken(saved.notesToken);
      setConsultation(saved);
      setDraft(consultationDraft(saved));
      setSuccess(followUpPlan.enabled ? "Consultation draft saved. Optional follow-up is not scheduled until signing; keep this encounter open." : "Consultation draft saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save draft.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function sign(reviewed: ReviewedOrders) {
    if (!reviewing || !selected || !consultation || selected.status !== "IN_CONSULTATION" || !draft.diagnosis.trim()
      || busy || signInFlight.current || queueActionsInFlight.current.size || orderDraftActive) return;
    const planError = followUpPlanError(followUpPlan, clinicCalendarDate());
    if (planError) { setError(planError); return; }
    signInFlight.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const queueId = selected.queueEntryId;
      const visitId = selected.patientVisitId;
      const verified = verifyConsultationReview(reviewed, queueId, visitId, consultation.notesToken);
      // The server compares both tokens and performs the entire clinical write
      // in one transaction. No separate save or prescription-sign request.
      const signed = await signConsultation(queueId, draft, consultation.notesToken, verified.reviewToken);
      if (signed.consultationStatus !== "SIGNED" || signed.queueEntryId !== selected.queueEntryId
        || signed.patientVisitId !== selected.patientVisitId || !signed.signedAt) throw new Error("The server could not confirm signing. Reopen the encounter to verify its status.");
      setConsultation(signed);
      setDraft(consultationDraft(signed));
      setReviewing(false);
      setCompletionNotice({ encounter: selected, signed, hasPrescription: verified.prescriptions.some(p => p.status === "DRAFT" || p.status === "SIGNED") });
      setOrderRefreshRevision(value => value + 1);
      requestAnimationFrame(() => { if (workspaceScroll.current) workspaceScroll.current.scrollTop = 0; });
      setSelected(current => current?.queueEntryId === selected.queueEntryId
        ? { ...current, status: "CONSULTATION_SIGNED" } : current);
      setQueue(current => current.map(item => item.queueEntryId === selected.queueEntryId
        ? { ...item, status: "CONSULTATION_SIGNED" } : item));
      const completion = selected.followUpId != null
        ? "Consultation signed; the linked follow-up is complete."
        : "Consultation signed.";
      setSuccess(signed.checkoutStatus === "PENDING" ? `${completion} Checkout can now review the encounter.` : completion);
      setCountRevision(current => current + 1);
      const existingFollowUp = await loadSignedFollowUp(signed.patientVisitId, selected.patientId);
      if (followUpPlan.enabled) {
        setShowCompletedPlanner(true);
        if (existingFollowUp.scheduled) {
          if (existingFollowUp.scheduled.followUpDate !== followUpPlan.date
              || (existingFollowUp.scheduled.followUpNotes ?? "").trim() !== followUpPlan.notes.trim())
            setFollowUpError("An existing follow-up was retained. Your proposed new plan was not scheduled; manage the existing appointment in Patient Records.");
        } else if (!existingFollowUp.blocked) {
          await persistNextFollowUp(signed.patientVisitId, selected.patientId, followUpPlan);
        }
      }
      await refresh().catch(() => setError("Consultation signed. The queue could not refresh."));
    } catch (cause) {
      setOrderRefreshRevision(value => value + 1);
      setReviewRevision(value => value + 1);
      // If the response was lost, inspect server state; never assume that our
      // exact draft won or automatically schedule a next follow-up on it.
      const current = await getConsultation(selected.queueEntryId).catch(() => null);
      if (current?.consultationStatus === "SIGNED" && current.queueEntryId === selected.queueEntryId
          && current.patientVisitId === selected.patientVisitId) {
        setError("The server reports this consultation is already signed. Close review and reopen the signed record to verify its contents and follow-up. Do not sign again.");
      } else {
        setError(`${cause instanceof Error ? cause.message : "Could not complete consultation."} Review current records before retrying. If status is uncertain, close review and reopen the encounter.`);
      }
    } finally {
      signInFlight.current = false;
      setBusy(false);
    }
  }
  async function returnAfterCompletion() {
    if (busy || !completionNotice) return;
    if (!await backToQueue()) return;
    setQueueFilter("active");
    setQueueSearch("");
    setCountRevision(current => current + 1);
    await refresh().catch(() => setError("Consultation signed. Queue refresh failed. Select Refresh to retry."));
  }
  function selectConsultationTab(tab: ConsultationTab) {
    setConsultationTab(tab);
    requestAnimationFrame(() => {
      const scroller = workspaceScroll.current;
      const documentation = scroller?.querySelector<HTMLElement>(".signature-documentation");
      if (!scroller || !documentation) return;
      // Reset a long tab to the start of its document, not the patient context.
      const documentTop = scroller.scrollTop + documentation.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (scroller.scrollTop > documentTop) scroller.scrollTop = Math.max(0, documentTop);
    });
  }
  function openTreatmentSection(section: "prescriptions" | "investigations" | "referrals") {
    setConsultationTab(section === "prescriptions" ? "prescriptions" : "tests");
    requestAnimationFrame(() => {
      const target = document.getElementById(`doctor-treatment-${section}`);
      if (target instanceof HTMLDetailsElement) target.open = true;
      const heading = target?.querySelector<HTMLElement>("summary, h5");
      heading?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start", behavior: "auto" });
    });
  }
  function viewCompletedRecord(orders = false) {
    setCompletionNotice(null);
    if (orders) openTreatmentSection("prescriptions");
    else {
      selectConsultationTab("notes");
    }
  }
  async function loadSignedFollowUp(visitId: number, patientId: number) {
    try {
      const state = nextFollowUpState(await getVisitFollowUps(visitId, patientId));
      setScheduledFollowUp(state.scheduled);
      setFollowUpReadBlock(state.blocked);
      return state;
    } catch (cause) {
      const blocked = cause instanceof Error ? cause.message : "Saved follow-up status is unavailable.";
      setScheduledFollowUp(null);
      setFollowUpReadBlock(blocked);
      return { scheduled: null, blocked };
    }
  }

  async function persistNextFollowUp(visitId: number, patientId: number, plan: FollowUpPlan) {
    if (followUpInFlight.current) return;
    followUpInFlight.current = true;
    setFollowUpError("");
    try {
      const scheduled = await scheduleNextFollowUp(visitId, patientId, plan);
      setScheduledFollowUp(scheduled);
      notifyDashboardStatsChanged();
    } catch (cause) {
      // Signing succeeded independently. Never re-sign a consultation to recover scheduling.
      setFollowUpError(cause instanceof Error ? cause.message : "Follow-up was not confirmed. Retry the same plan.");
    } finally {
      followUpInFlight.current = false;
    }
  }

  async function saveSignedFollowUp() {
    if (busy || followUpInFlight.current || followUpReadBlock || scheduledFollowUp || !selected || consultation?.consultationStatus !== "SIGNED"
        || consultation.patientVisitId !== selected.patientVisitId || !followUpPlan.enabled) return;
    setBusy(true);
    try {
      await persistNextFollowUp(selected.patientVisitId, selected.patientId, followUpPlan);
    } finally { setBusy(false); }
  }

  function updateFollowUpPlan(plan: FollowUpPlan) {
    setFollowUpPlan(plan);
    setFollowUpError("");
  }



  function signedFollowUpContent(inCompletion = false) {
    return <div className="next-followup-result">
      {followUpReadBlock ? <div className="doctor-completion-warning" role="alert">
        <strong>Follow-up needs review</strong><p>{followUpReadBlock}</p>
      </div> : scheduledFollowUp ? <div className="doctor-completion-checks" role="status">
        <strong>✓ Follow-up scheduled for {formatClinicDate(scheduledFollowUp.followUpDate)}</strong>
        {scheduledFollowUp.followUpNotes && <p>{scheduledFollowUp.followUpNotes}</p>}
        {followUpError && <p role="alert">{followUpError}</p>}
      </div> : <>
        {followUpError && <div className="doctor-completion-warning" role="alert"><strong>Clinical record signed. Follow-up not confirmed.</strong><p>{followUpError}</p></div>}
        <NextFollowUpPlan plan={followUpPlan} onChange={updateFollowUpPlan} disabled={busy || Boolean(followUpError)} signed />
        {followUpPlan.enabled && <button type="button" className="button-secondary"
          disabled={busy || !followUpPlan.date} onClick={() => void saveSignedFollowUp()}>
          {busy ? "Saving…" : followUpError ? "Retry follow-up" : "Schedule follow-up"}
        </button>}
      </>}
      {selected && (!inCompletion || followUpError || followUpReadBlock) && <button type="button" className="button-secondary" disabled={busy} onClick={async () => {
        if (leaveGuard.current && !await leaveGuard.current()) return;
        onOpenVisit(selected.patientVisitId);
      }}>Manage in Patient Records</button>}
    </div>;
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
      <span className="doctor-record-field-label">{["chiefComplaints", "generalExamination", "diagnosis", "treatmentPlan"].includes(key) && <ConsultationIcon name={key === "chiefComplaints" ? "person" : key === "generalExamination" ? "exam" : key === "diagnosis" ? "diagnosis" : "pill"} />}<span className="doctor-field-title">{label}
        {key === "diagnosis" && <span className="doctor-sign-requirement">Required to sign</span>}
        {key === "chiefComplaints" && <span id="doctor-complaint-count" className="doctor-complaint-count">
          {draft.chiefComplaints.length} / {presentingComplaintsLimit}
        </span>}
      </span></span>
      <textarea name={key} rows={2} placeholder={placeholder}
        maxLength={key === "chiefComplaints" ? presentingComplaintsLimit : 20000}
        aria-describedby={key === "chiefComplaints" ? "doctor-complaint-count" : undefined} value={draft[key]}
        onChange={(event) => updateDraft(key, event.target.value)}
        disabled={busy || !selected || !["IN_CONSULTATION", "ON_HOLD"].includes(selected.status)} />
    </label>;
  }

  function renderSignatureField(key: keyof ConsultationDraft, label: string, placeholder: string, icon: string, extra?: ReactNode) {
    const fieldId = `signature-field-${key}`;
    return <div className={`signature-writing-row${key === "diagnosis" ? " signature-diagnosis" : ""}`}>
      <label className="signature-writing-label" htmlFor={fieldId}>
        <ConsultationIcon name={icon} />
        <span><strong>{label}</strong>
          {key === "chiefComplaints" && <small id="doctor-complaint-count">{draft.chiefComplaints.length} / {presentingComplaintsLimit}</small>}
          {key === "diagnosis" && <small>Required to sign</small>}
        </span>
      </label>
      <div className="signature-writing-body">
        <textarea id={fieldId} name={key} rows={2} placeholder={placeholder}
          maxLength={key === "chiefComplaints" ? presentingComplaintsLimit : 20000}
          aria-describedby={key === "chiefComplaints" ? "doctor-complaint-count" : undefined} value={draft[key]}
          onChange={event => updateDraft(key, event.target.value)}
          disabled={busy || !selected || !["IN_CONSULTATION", "ON_HOLD"].includes(selected.status)} />
        {extra}
      </div>
    </div>;
  }

  function updateDraft(key: keyof ConsultationDraft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  useEffect(() => {
    overviewFailure.current = () => { if (overviewTarget) onOverviewTargetHandled?.(); };
    overviewHandler.current = async items => {
      if (!active || !overviewTarget) return;
      onOverviewTargetHandled?.();
      if ("filter" in overviewTarget) {
        if (selected && !await backToQueue()) return;
        if (!overviewActive.current) return;
        setQueueSearch("");
        setQueueFilter(normalizeQueueFilter(overviewTarget.filter));
        return;
      }
      const item = items.find(row => row.queueEntryId === overviewTarget.queueEntryId && row.patientVisitId === overviewTarget.patientVisitId);
      if (!item || item.status !== overviewTarget.expectedStatus || item.status === "CONSULTATION_SIGNED") {
        if (selected && !await backToQueue()) return;
        setQueueFilter("active"); setQueueSearch("");
        setError("This encounter has changed. Please select the patient from the refreshed queue.");
        return;
      }
      if (selected?.queueEntryId === item.queueEntryId && selected.patientVisitId === item.patientVisitId) {
        // Keep the current editor and any unsaved draft; don't reopen or start it again.
        setSelected(item);
        return;
      }
      await enter(item, true);
    };
  });

  const query = queueSearch.trim().toLowerCase();
  const visibleQueue = queue.filter(item => {
    const statusMatches = queueFilter === "active" ? item.status !== "CONSULTATION_SIGNED"
      : queueFilter === "emergency" ? item.status === "WAITING" && item.emergencyPriority
      : queueFilter === "progress" ? ["CLAIMED", "IN_CONSULTATION"].includes(item.status)
      : queueFilter === "consulting" ? activeConsultationStatuses.includes(item.status)
      : item.status === queueFilter;
    return statusMatches && `${item.patientName} ${item.patientId} ${item.patientVisitId}`.toLowerCase().includes(query);
  });

  const notice = <>
    {error && <p className="doctor-opd-error" role="alert">{error}</p>}
    {success && <p className="doctor-opd-success" role="status">{success}</p>}
  </>;

  if (!selected) return (
    <section className="doctor-opd doctor-opd-overview doctor-experience-queue" aria-label="Consultation queue">
      {notice}
      {queueAvailable && <div className="doctor-experience-summary">
        <div className="doctor-experience-summary-heading"><h2>Assigned consultations</h2>
          {todaysVisits !== null && <span>Today's visits: {todaysVisits}</span>}
        </div>
        <div className="gbk-queue-totals" aria-label="Today's completed activity">
          {queueSummary?.clinicDate === clinicCalendarDate()
            ? <><span>Signed today: <strong>{queueSummary.signedToday}</strong></span><span>Checkout completed today: <strong>{queueSummary.checkoutCompletedToday}</strong></span></>
            : <span>Today's completion totals unavailable · Refresh to retry</span>}
        </div>
        <div className="doctor-experience-queue-groups" aria-label="Assigned queue totals">
          {queueGroups.map(group => <button type="button" key={group.filter}
            className="doctor-experience-queue-card" data-status={group.filter}
            aria-pressed={queueFilter === group.filter}
            disabled={loading || refreshing || pendingQueueActions.size > 0}
            onClick={() => setQueueFilter(group.filter)}>
            <span>{group.label}</span>
            <strong>{queue.filter(item => group.filter === "consulting"
              ? activeConsultationStatuses.includes(item.status) : item.status === group.filter).length}</strong>
          </button>)}
        </div>
      </div>}
      <section className="doctor-opd-queue" aria-label="Assigned Doctor queue">
        <div className="doctor-queue-toolbar">
          <label>Search patients<input ref={queueSearchInput} type="search" value={queueSearch}
            onChange={(event) => setQueueSearch(event.target.value)} placeholder="Name, patient ID or visit ID" /></label>
          <label>Status<select value={queueFilter} onChange={(event) => setQueueFilter(event.target.value)}>
            <option value="active">All active</option>
            {queueGroups.map(group => <option key={group.filter} value={group.filter}>{group.label}</option>)}
            <option value="emergency">Emergency waiting</option>
            {["progress", "ON_HOLD", "CLAIMED", "IN_CONSULTATION"].includes(queueFilter) &&
              <option value={queueFilter}>{queueFilter === "ON_HOLD" ? "In consultation · Paused only" : "In consultation · Selected overview filter"}</option>}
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
              <td data-label="Status"><span className={`doctor-opd-status ${item.status.toLowerCase().replaceAll("_", "-")}`}>{queueStatuses[item.status] ?? "Unavailable"}{item.status === "ON_HOLD" && " · Paused"}</span></td>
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
  const signBlockReason = actionPending ? "Consultation update in progress."
    : orderBlocker === "saving" ? "Saving treatment. Please wait."
    : orderBlocker === "medicine-editor" ? "Save the medicine or cancel medicine entry."
    : orderBlocker === "prescription" ? "Finish the prescription before completing the consultation."
    : orderBlocker === "investigation" ? "Save or clear the unfinished test."
    : orderBlocker === "referral" ? "Save or clear the unfinished referral."
    : selected.status !== "IN_CONSULTATION" ? "Resume consultation before signing."
    : !draft.diagnosis.trim() ? "Enter a diagnosis before signing."
    : followUpPlan.enabled && !followUpPlan.date ? "Choose a follow-up date or select None." : "";
  const pendingTreatmentSection = orderBlocker === "prescription" || orderBlocker === "medicine-editor" ? "prescriptions"
    : orderBlocker === "investigation" ? "investigations"
    : orderBlocker === "referral" ? "referrals" : null;
  return (
    <section className="doctor-opd doctor-opd-focused doctor-experience-workspace signature-consultation" aria-label="Encounter workspace">
      <div className="doctor-opd-workspace">
        <header className="doctor-opd-workspace-header">
          <PatientIdentity item={selected} headingRef={encounterHeading} />
          <div className="signature-patient-meta"><div><small>Patient ID</small><strong>#{selected.patientId}</strong></div><div><small>Visit ID</small><strong>#{selected.patientVisitId}</strong></div><div><small>Check-in</small><strong>{formatClinicCheckIn(selected.checkedInAt)}</strong></div></div>
          <div className="doctor-patient-status">
            <span className={`doctor-opd-status ${selected.status.toLowerCase().replaceAll("_", "-")}`}>{selected.status === "CONSULTATION_SIGNED" && consultation?.checkoutStatus === "COMPLETE" ? "Checkout completed" : queueStatuses[selected.status]}{selected.status === "ON_HOLD" && " · Paused"}</span>
            {selected.emergencyPriority && <span className="doctor-opd-priority">Emergency priority</span>}
            {selected.status === "IN_CONSULTATION" && <button type="button" className="button-secondary" disabled={actionPending}
              onClick={() => void action(selected.queueEntryId, holdDoctorConsultation, "Consultation placed on hold.")}><ConsultationIcon name="pause" />Hold</button>}
            {selected.status === "ON_HOLD" && <button type="button" className="button-secondary" disabled={actionPending}
              onClick={() => void action(selected.queueEntryId, resumeDoctorConsultation, "Consultation resumed.")}>Resume</button>}
          </div>
        </header>
        <div className="doctor-opd-scroll" ref={workspaceScroll}>
          <ConsultationVitals intake={intake?.intake} compact />
          {intake?.intake.allergies?.trim() && <p className="doctor-opd-emergency-note"><strong>Allergies</strong> {intake.intake.allergies}</p>}
          {notice}
          {contextUnavailable.length > 0 && <p className="doctor-opd-error" role="alert">{contextUnavailable.join(", ")} unavailable. Reopen the encounter to retry.</p>}
              {selected.followUpId != null && (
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
                <aside className="doctor-experience-rail" aria-label="Patient context">
                <section className="doctor-opd-panel doctor-patient-context" aria-label="Patient snapshot">
                  <div className="doctor-experience-snapshot">
                    <h3>Patient snapshot</h3>
                    <p>Mobile: {display(selected.patientMobile)}</p>
                  </div>
                  <div>
                    <h3 id="doctor-patient-reported-complaints"><ConsultationIcon name="record" />Patient-reported complaints</h3>
                    {reportedComplaints?.trim() ? (
                      <div className="doctor-reported-complaints" role="region" aria-labelledby="doctor-patient-reported-complaints" tabIndex={0}>
                        <p>{reportedComplaints}</p>
                      </div>
                    ) : <p>{reportedComplaints !== undefined ? "Not recorded"
                      : !consultation && busy ? "Loading patient-reported complaints…" : "Patient-reported complaints unavailable."}</p>}
                  </div>
                  <div>
                    <h3><ConsultationIcon name="shield" />Allergies</h3>
                    <p>{intake ? display(intake.intake.allergies) : busy ? "Loading allergies…" : "Allergy information unavailable."}</p>
                  </div>
                </section>
                <div className="signature-education"><PatientEducationPanel compact /></div>
              <section className="doctor-experience-history" aria-label="Clinical history and nursing details">
              <details key={`nursing-${selected.queueEntryId}`} className="doctor-opd-panel" open={Boolean(intake?.intake.nursingNotes?.trim() || intake?.intake.medicationReconciliation?.trim())}>
                <summary>Nursing details{intake?.intake.nursingNotes?.trim() || intake?.intake.medicationReconciliation?.trim() ? " · Notes available" : ""}</summary>
                {intake ? (
                  <>
                    <p className="doctor-opd-nurse-meta">
                      {intake.nurseName} (Staff #{intake.nurseStaffId}) ·
                      handed off {formatClinicCheckIn(intake.handoffAt)}
                    </p>
                    <p className="doctor-opd-nurse-meta">Height {withUnit(intake.intake.heightCm, "cm")} &middot; BMI {display(intake.intake.bmi)}</p>
                    <div className="doctor-opd-clinical-text">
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
              <details className="doctor-opd-panel" id="doctor-relevant-history" key={`history-${selected.queueEntryId}`}>
                <summary>
                  Previous visits{!busy && !contextUnavailable.includes("Patient history") ? ` (${history.length} shown)` : ""}
                </summary>
                {contextUnavailable.includes("Patient history") ? <p>Patient history unavailable.</p> : history.length === 0 ? (
                  <p>{busy ? "Loading patient history..." : "No prior clinical history was found for this patient."}</p>
                ) : (
                  history.map((item) => (
                    <details
                      className="doctor-opd-history-item doctor-experience-history-item"
                      key={item.visitId}
                    >
                      <summary><strong>{item.visitNumber != null && item.visitNumber > 0 ? `Visit #${item.visitNumber} · ` : ""}{item.visitDate ? formatClinicDate(item.visitDate) : "Prior visit"} · ID #{item.visitId}</strong></summary>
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
                    </details>
                  ))
                )}
              </details>
              </section>
                </aside>
                <div className="doctor-opd-documentation signature-documentation">
                  <nav className="signature-tabs" role="tablist" aria-label="Consultation sections">
                    {consultationTabs.map((tab, index) => <button key={tab.id} type="button" id={`signature-tab-${tab.id}`}
                      role="tab" aria-selected={consultationTab === tab.id} aria-controls={`signature-panel-${tab.id}`}
                      tabIndex={consultationTab === tab.id ? 0 : -1}
                      onClick={() => selectConsultationTab(tab.id)}
                      onKeyDown={event => {
                        const nextIndex = event.key === "ArrowRight" ? (index + 1) % consultationTabs.length
                          : event.key === "ArrowLeft" ? (index + consultationTabs.length - 1) % consultationTabs.length
                          : event.key === "Home" ? 0 : event.key === "End" ? consultationTabs.length - 1 : -1;
                        if (nextIndex < 0) return;
                        event.preventDefault();
                        const next = consultationTabs[nextIndex].id;
                        selectConsultationTab(next);
                        document.getElementById(`signature-tab-${next}`)?.focus();
                      }}><ConsultationIcon name={tab.icon} />{tab.label}</button>)}
                  </nav>
              <section className="doctor-opd-panel consultation-form-panel signature-tab-panel" id="signature-panel-notes" role="tabpanel" aria-labelledby="signature-tab-notes" hidden={consultationTab !== "notes"}>
                {!consultation ? (
                  <p role="status">{busy ? "Loading consultation…" : "Consultation unavailable. Reopen the encounter to try again."}</p>
                ) : consultation.consultationStatus === "SIGNED" ? (
                  <>
                    <header className="signature-mast">
                      <div className="signature-mast-title"><ConsultationIcon name="record" /><div>
                        <h3>Signed clinical record</h3>
                        <small>{consultation.signedAt ? `Signed ${formatClinicCheckIn(consultation.signedAt)}` : "Consultation signed"}</small>
                      </div></div>
                      <span className="signature-mast-status signature-mast-signed"><span aria-hidden="true">✓</span> Signed · Read-only</span>
                    </header>
                    <dl className="signature-writing-sheet signature-signed-sheet">
                      {([
                        ["Chief complaints", consultation.chiefComplaints, "person"],
                        ["Examination findings", consultation.generalExamination, "exam"],
                        ["Diagnosis", consultation.diagnosis, "diagnosis"],
                        ["Treatment & advice", consultation.treatmentPlan, "pill"],
                      ] as const).map(([label, value, icon]) => <div key={label} className={`signature-writing-row${icon === "diagnosis" ? " signature-diagnosis" : ""}`}>
                        <dt className="signature-writing-label"><ConsultationIcon name={icon} /><span><strong>{label}</strong></span></dt>
                        <dd className={`signature-writing-body signature-signed-value${value?.trim() ? "" : " signature-not-recorded"}`}>{value?.trim() ? display(value) : "Not recorded"}</dd>
                      </div>)}
                    </dl>
                    <details className="doctor-simple-details">
                      <summary>Additional clinical details</summary>
                      <div className="doctor-opd-signed-grid">
                        {([ ["History of present illness", consultation.presentIllness], ["Clinical assessment", consultation.assessment], ["Heart examination", consultation.heartExamination], ["Lungs examination", consultation.lungsExamination], ["Abdominal examination", consultation.abdomenExamination], ["Rectal examination", consultation.rectalExamination], ["Additional notes", consultation.doctorNotes] ] as const).map(([label, value]) => <div key={label}><strong>{label}</strong><p>{display(value)}</p></div>)}
                      </div>
                    </details>
                    <details className="doctor-simple-details signature-addenda">
                      <summary><span>Auditable addenda <span className="signature-summary-count">({addenda.length})</span></span><span>{addendumText.trim() ? "Unsaved correction" : "Add correction"}</span></summary>
                      <div className="doctor-opd-addenda">
                      <p className="signature-addenda-note">Add a dated correction or clarification without changing the signed record.</p>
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
                          Save addendum
                        </button>
                      </form>
                      </div>
                    </details>
                  </>
                ) : (
                  <form id="doctor-consultation-form" onSubmit={(event) => void saveDraft(event)}>
                    <div className="doctor-simple-record">
                      <header className="signature-mast">
                        <div className="signature-mast-title"><ConsultationIcon name="record" /><h3>Clinical documentation</h3></div>
                        <span className="signature-mast-status" role="status">{Object.keys(draft).some(key => draft[key as keyof ConsultationDraft] !== (consultation[key as keyof ConsultationDraft] ?? "")) ? "Unsaved changes" : success === "Consultation draft saved." ? "Draft saved" : "Draft"}</span>
                      </header>
                      <div className="signature-writing-sheet">
                        {renderSignatureField("chiefComplaints", "Chief complaints", "Symptoms or reason for today's visit", "person", <>
                          <div className="doctor-experience-chips" aria-label="Common complaints">
                            {commonComplaints.map(complaint => <button key={complaint} type="button"
                              disabled={!canSave || actionPending || appendComplaint(draft.chiefComplaints, complaint) === draft.chiefComplaints}
                              onClick={() => setDraft(current => ({ ...current, chiefComplaints: appendComplaint(current.chiefComplaints, complaint) }))}>{complaint}</button>)}
                          </div>
                          {reportedComplaints?.trim() && !draft.chiefComplaints.trim() && reportedComplaints.length <= presentingComplaintsLimit && <button type="button" className="doctor-copy-complaints" disabled={!canSave || actionPending} onClick={() => updateDraft("chiefComplaints", reportedComplaints)}>Use patient-reported complaints</button>}
                        </>)}
                        {renderSignatureField("generalExamination", "Examination findings", "Relevant findings from your examination", "exam")}
                        {renderSignatureField("diagnosis", "Diagnosis", "Working or confirmed diagnosis", "diagnosis")}
                        {renderSignatureField("treatmentPlan", "Treatment & advice", "Treatment plan, precautions and patient advice", "pill")}
                      </div>
                      <details key={selected.queueEntryId} className="doctor-simple-details">
                        <summary>Additional clinical details <span>{(["presentIllness", "assessment", "heartExamination", "lungsExamination", "abdomenExamination", "rectalExamination", "doctorNotes"] as const).filter(key => draft[key].trim()).length ? "· Contains recorded details" : "· Optional"}</span></summary>
                        <div className="doctor-opd-form-grid doctor-simple-extra">
                          {([
                            ["presentIllness", "History of present illness", "Onset, duration and relevant history"],
                            ["assessment", "Clinical assessment", "Clinical impression"],
                            ["heartExamination", "Heart examination", "Cardiovascular findings"],
                            ["lungsExamination", "Lungs examination", "Respiratory findings"],
                            ["abdomenExamination", "Abdominal examination", "Abdominal findings"],
                            ["rectalExamination", "Rectal examination", "Findings if examined"],
                            ["doctorNotes", "Additional notes", "Other relevant clinical notes"],
                          ] as const).map(renderClinicalField)}
                        </div>
                      </details>
                    </div>
                  </form>
                )}
              </section>
              <section className="doctor-opd-panel doctor-unified-treatment signature-orders-host" hidden={consultationTab !== "prescriptions" && consultationTab !== "tests"}>
                <ClinicalOrdersPanel
                  key={`${selected.queueEntryId}-${orderRefreshRevision}`}
                  queueEntryId={selected.queueEntryId}
                  activeSection={consultationTab === "tests" ? "tests" : "prescriptions"}
                  encounterStatus={selected.status}
                  checkoutStatus={consultation?.checkoutStatus}
                  patientName={selected.patientName}
                  patientId={selected.patientId}
                  patientVisitId={selected.patientVisitId}
                  onDraftActivity={setOrderBlocker}
                />
              </section>
              <section id="signature-panel-followup" role="tabpanel" aria-labelledby="signature-tab-followup" className="signature-tab-panel signature-followup" hidden={consultationTab !== "followup"}>
                <header className="signature-mast"><div className="signature-mast-title"><ConsultationIcon name="history" /><h3>Follow-up plan</h3></div><span className="signature-mast-status">{scheduledFollowUp ? "Scheduled" : followUpPlan.enabled ? "Planned" : "Optional"}</span></header>
                <div id="doctor-next-followup">
                  {!consultation ? <p className="signature-empty">Consultation unavailable.</p> : consultation.consultationStatus === "SIGNED" ? signedFollowUpContent()
                    : <NextFollowUpPlan plan={followUpPlan} onChange={updateFollowUpPlan} disabled={!canSave || actionPending} />}
                </div>
              </section>
                </div>
              </div>
        </div>
        <div className="doctor-opd-form-actions" aria-label="Consultation actions">
          <button type="button" className="button-secondary" onClick={backToQueue} disabled={actionPending}><ConsultationIcon name="back" />Back to queue</button>
          <span className={`doctor-draft-status${dirty ? " workspace-draft-state" : ""}`} role="status">{dirty ? "Unsaved changes" : consultation?.consultationStatus === "SIGNED" ? "Signed clinical record · Read-only" : success === "Consultation draft saved." ? "Draft saved" : ""}</span>
          {active && consultationTab === "notes" && consultation?.consultationStatus === "SIGNED" &&
            <SignedConsultationPrint key={selected.queueEntryId} encounter={selected} disabled={actionPending || dirty || Boolean(completionNotice)} />}
          {canSave && <>
            {signBlockReason && <div className="doctor-sign-blocker" role="status" id="doctor-sign-blocker">
              <span>{signBlockReason}</span>
              {pendingTreatmentSection && !actionPending && consultationTab !== (pendingTreatmentSection === "prescriptions" ? "prescriptions" : "tests") && <button type="button" className="button-secondary" onClick={() => openTreatmentSection(pendingTreatmentSection)}>Go to {pendingTreatmentSection === "prescriptions" ? "medicines" : pendingTreatmentSection === "investigations" ? "tests" : "referrals"}</button>}
            </div>}
            {consultationTab !== "prescriptions" && <button type="submit" form="doctor-consultation-form" className="button-secondary" disabled={actionPending}><ConsultationIcon name="save" />Save consultation notes</button>}
            <button type="button" className="button-primary" onClick={() => { setError(""); setReviewing(true); }}
              aria-describedby={signBlockReason ? "doctor-sign-blocker" : undefined}
              disabled={Boolean(signBlockReason)}><ConsultationIcon name="sign" />Review &amp; complete</button>
          </>}
        </div>
        {reviewing && <ConsultationReview key={`${selected.queueEntryId}-${reviewRevision}`} encounter={selected} draft={draft} expectedNotesToken={consultation?.notesToken}
          vitals={intake?.intake ? <ConsultationVitals intake={intake.intake} /> : null} allergies={intake?.intake.allergies}
          missingVitals={intake?.intake ? [
            ...(intake.intake.bpSystolic == null || intake.intake.bpDiastolic == null ? ["Blood pressure"] : []),
            ...(intake.intake.pulseRate == null ? ["Pulse"] : []),
            ...(intake.intake.temperatureC == null ? ["Temperature"] : []),
            ...(intake.intake.oxygenSaturation == null ? ["Oxygen saturation"] : []),
            ...(intake.intake.respiratoryRate == null ? ["Respiratory rate"] : []),
            ...(intake.intake.weightKg == null ? ["Weight"] : []),
          ] : []}
          followUpPlan={followUpPlan} busy={busy} error={error} onDismiss={() => setReviewing(false)} onConfirm={(orders) => void sign(orders)} />}
        {completionNotice && <ConsultationDialog key={`completion-${completionNotice.signed.patientVisitId}`} title="Consultation completed" variant="review" presentation="signature-completion" busy={busy} onDismiss={() => viewCompletedRecord()}
          actions={<>
            <button type="button" className="button-primary" disabled={busy} onClick={() => void returnAfterCompletion()}>Back to consultation queue <span aria-hidden="true">→</span></button>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => viewCompletedRecord()}><ConsultationIcon name="record" />View signed record</button>
            {!showCompletedPlanner && !scheduledFollowUp && !followUpReadBlock && <button type="button" className="button-secondary" disabled={busy} onClick={() => setShowCompletedPlanner(true)}><ConsultationIcon name="history" />Plan follow-up</button>}
          </>}>
          <div className="doctor-completion">
            <div className="signature-completion-hero">
              <div className="doctor-completion-mark" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><path d="m13 24 7 7 15-15" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
              <div><h3>Consultation completed</h3><p className="doctor-completion-subtitle">Clinical record successfully signed. It is now read-only.</p></div>
            </div>
            <div className="gbk-popup-receipt">
              <div className="doctor-completion-identity signature-completion-patient">
                <PatientIdentity item={completionNotice.encounter} />
                <span className="gbk-popup-signed"><span aria-hidden="true">✓</span> Signed</span>
                <dl><div><dt>Visit</dt><dd>#{completionNotice.signed.patientVisitId}</dd></div>
                  {completionNotice.signed.signedAt && <div><dt>Signed at</dt><dd>{formatClinicCheckIn(completionNotice.signed.signedAt)}</dd></div>}
                </dl>
              </div>
              {(completionNotice.hasPrescription || completionNotice.encounter.followUpId != null || completionNotice.signed.checkoutStatus === "PENDING") && <ul className="doctor-completion-checks signature-completion-checks" aria-label="Verified actions and next steps">
                {completionNotice.hasPrescription && <li><span className="signature-completion-tick" aria-hidden="true">✓</span><span><strong>Prescription signing verified</strong></span></li>}
                {completionNotice.encounter.followUpId != null && <li><span className="signature-completion-tick" aria-hidden="true">✓</span><span><strong>Linked follow-up completed</strong></span></li>}
                {completionNotice.signed.checkoutStatus === "PENDING" && <li className="signature-completion-next"><span className="signature-completion-tick" aria-hidden="true">→</span><span><strong>Checkout ready for review</strong></span><small className="gbk-popup-pending">Pending</small></li>}
              </ul>}
            </div>
            {(showCompletedPlanner || followUpReadBlock || scheduledFollowUp) && signedFollowUpContent(true)}
            {error && <p className="doctor-opd-error" role="alert">{error}</p>}
          </div>
        </ConsultationDialog>}
      </div>
    </section>
  );
}
export default DoctorOpdWorkspace;
