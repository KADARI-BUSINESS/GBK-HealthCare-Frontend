import { formatClinicCheckIn, formatQueueElapsed } from "./staff/queueTime";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  addConsultationAddendum,
  claimDoctorEncounter,
  getConsultation,
  getConsultationAddenda,
  getDoctorNursingIntake,
  getDoctorOpdQueue,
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
import ClinicalOrdersPanel from "./ClinicalOrdersPanel";
import { useClinicalDraftGuard, type ClinicalLeaveGuard } from "./common/useClinicalDraftGuard";
import "./DoctorOpdWorkspace.css";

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

const workspaceSections = { record: "Clinical record", context: "Nursing & history", orders: "Clinical orders" } as const;

function consultationDraft(consultation: DoctorConsultation): ConsultationDraft {
  const draft = { ...blankDraft };
  for (const key of Object.keys(draft) as (keyof ConsultationDraft)[]) draft[key] = consultation[key] ?? "";
  return draft;
}

function DoctorOpdWorkspace({ active, leaveGuard, onOpenVisit }: {
  active: boolean;
  leaveGuard: ClinicalLeaveGuard;
  onOpenVisit: (id: number) => void;
}) {
  const [queueFilter, setQueueFilter] = useState("active");
  const [queueSearch, setQueueSearch] = useState("");
  const [queue, setQueue] = useState<DoctorOpdQueueItem[]>([]);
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pendingQueueActions, setPendingQueueActions] = useState<Set<number>>(
    new Set(),
  );
  const queueActionsInFlight = useRef(new Set<number>());
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const selectedEncounterId = selected?.queueEntryId;
  useEffect(() => {
    if (selectedEncounterId && window.matchMedia("(max-width: 1060px)").matches) {
      encounterHeading.current?.focus();
    }
  }, [selectedEncounterId]);
  const queueRequest = useRef<Promise<DoctorOpdQueueItem[]> | null>(null);
  const dirty = Boolean(addendumText.trim()) || orderDraftActive || Boolean(
    consultation && (Object.keys(draft) as (keyof ConsultationDraft)[]).some((key) => draft[key] !== (consultation[key] ?? "")),
  );
  useClinicalDraftGuard(dirty, busy, leaveGuard);
  const refresh = useCallback(async () => {
    const result = await getDoctorOpdQueue();
    setQueue(result);
    setSelected((current) =>
      current
        ? (result.find((item) => item.queueEntryId === current.queueEntryId) ??
          current)
        : null,
    );
  }, []);
  useEffect(() => {
    if (!active || queueRequest.current) return;
    let alive = true;
    const request = getDoctorOpdQueue();
    queueRequest.current = request;
    request
      .then((items) => {
        if (alive) setQueue(items);
      })
      .catch((cause) => {
        if (alive)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load Doctor queue.",
          );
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
    if (busy || leaveGuard.current?.() === false) return;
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
    if (!selected) return;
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
    if (
      !selected || busy || orderDraftActive ||
      !window.confirm(
        "Sign this consultation? The signed clinical record cannot be edited; corrections must be added as an addendum.",
      )
    )
      return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveConsultationDraft(selected.queueEntryId, draft);
      setConsultation(saved);
      setDraft(consultationDraft(saved));
      const signed = await signConsultation(selected.queueEntryId);
      setConsultation(signed);
      if (signed.consultationStatus === "SIGNED") {
        setSelected(current => current?.queueEntryId === selected.queueEntryId
          ? { ...current, status: "CONSULTATION_SIGNED" } : current);
        setQueue(current => current.map(item => item.queueEntryId === selected.queueEntryId
          ? { ...item, status: "CONSULTATION_SIGNED" } : item));
      }
      setSuccess(
        selected.encounterType === "FOLLOW_UP"
          ? "Consultation signed; the linked follow-up is complete. Checkout can now review the encounter."
          : "Consultation signed. Checkout can now review the encounter.",
      );
      await refresh().catch(() => setError("Consultation signed. The queue could not refresh."));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not sign consultation.",
      );
    } finally {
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
  function renderClinicalField([key, label]: readonly [keyof ConsultationDraft, string]) {
    return <label key={key}>
      {label}
      <textarea rows={key === "chiefComplaints" || key === "diagnosis" ? 2 : 3}
        maxLength={20000} value={draft[key]}
        onChange={event => updateDraft(key, event.target.value)}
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

  return (
    <section className="doctor-opd" aria-labelledby="doctor-opd-title">
      <div className="doctor-opd-intro">
        <div>
          <h2 id="doctor-opd-title">Consultation queue</h2>
          <p>
            Encounters handed off by nursing and assigned to your Doctor
            account.
          </p>
        </div>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setError("");
            void refresh().catch((cause) =>
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Queue refresh failed.",
              ),
            );
          }}
        >
          ↻ Refresh queue
        </button>
      </div>
      {error && (
        <p className="doctor-opd-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="doctor-opd-success" role="status">
          {success}
        </p>
      )}
      <div className="doctor-opd-layout">
        <section
          className="doctor-opd-queue"
          aria-label="Assigned Doctor queue"
        >
          <header>
            <h3>Assigned encounters</h3>
            <span>{loading ? "Loading" : `${visibleQueue.length} shown`}</span>
          </header>
          <div className="doctor-queue-toolbar">
            <label>Search queue<input type="search" value={queueSearch} onChange={event => setQueueSearch(event.target.value)} placeholder="Name, patient ID or encounter ID" /></label>
            <label>Status<select value={queueFilter} onChange={event => setQueueFilter(event.target.value)}>
              <option value="active">Active encounters</option>
              <option value="WAITING">Waiting</option>
              <option value="CLAIMED">Claimed</option>
              <option value="IN_CONSULTATION">In progress</option>
              <option value="ON_HOLD">On hold</option>
              <option value="CONSULTATION_SIGNED">Signed in queue</option>
            </select></label>
          </div>
          {loading ? (
            <p className="doctor-opd-state" role="status">
              Loading your queue…
            </p>
          ) : visibleQueue.length === 0 ? (
            <p className="doctor-opd-state">
              No encounters match this view.
            </p>
          ) : (
            <div className="doctor-opd-queue-list">
              {visibleQueue.map((item) => (
                <article
                  key={item.queueEntryId}
                  className={`${item.emergencyPriority ? "is-emergency" : ""}${selected?.queueEntryId === item.queueEntryId ? " is-selected" : ""}`}
                >
                  <div className="doctor-opd-card-top">
                    <strong>{item.patientName}</strong>
                    {item.emergencyPriority && (
                      <span className="doctor-opd-priority">Emergency</span>
                    )}
                  </div>
                  <small>
                    Patient #{item.patientId} · {item.patientAge} yrs ·{" "}
                    {item.patientGender}
                  </small>
                  <small>
                    Checked in{" "}
                    {formatClinicCheckIn(item.checkedInAt)}
                    {item.status === "WAITING" && ` · waiting ${formatQueueElapsed(item.waitingSeconds)}`}
                  </small>
                  <span
                    className={`doctor-opd-status ${item.status.toLowerCase().replaceAll("_", "-")}`}
                  >
                    {item.status.replaceAll("_", " ")}
                  </span>
                  <div className="doctor-opd-card-actions">
                    {item.status === "WAITING" && (
                      <button
                        type="button"
                        disabled={pendingQueueActions.has(item.queueEntryId)}
                        onClick={() =>
                          void action(
                            item.queueEntryId,
                            claimDoctorEncounter,
                            "Encounter claimed.",
                          )
                        }
                      >
                        {pendingQueueActions.has(item.queueEntryId)
                          ? "Claiming…"
                          : "Claim"}
                      </button>
                    )}
                    {item.status === "CLAIMED" && (
                      <button
                        type="button"
                        disabled={pendingQueueActions.has(item.queueEntryId)}
                        onClick={() =>
                          void action(
                            item.queueEntryId,
                            startDoctorConsultation,
                            "Consultation started.",
                          )
                        }
                      >
                        Start consultation
                      </button>
                    )}
                    {item.status === "IN_CONSULTATION" && (
                      <button
                        type="button"
                        disabled={pendingQueueActions.has(item.queueEntryId)}
                        onClick={() =>
                          void action(
                            item.queueEntryId,
                            holdDoctorConsultation,
                            "Consultation placed on hold.",
                          )
                        }
                      >
                        On hold
                      </button>
                    )}
                    {item.status === "ON_HOLD" && (
                      <button
                        type="button"
                        disabled={pendingQueueActions.has(item.queueEntryId)}
                        onClick={() =>
                          void action(
                            item.queueEntryId,
                            resumeDoctorConsultation,
                            "Consultation resumed.",
                          )
                        }
                      >
                        Resume
                      </button>
                    )}
                    <button
                      type="button"
                      className="open-workspace"
                      disabled={busy}
                      onClick={() => void open(item)}
                    >
                      {item.status === "CONSULTATION_SIGNED"
                        ? "View signed record"
                        : "Open workspace"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        <section
          className="doctor-opd-workspace"
          aria-label="Encounter workspace"
        >
          {!selected ? (
            <div className="doctor-opd-state doctor-opd-prompt">
              <strong>{queue.length ? "Select an assigned encounter" : "No encounter selected"}</strong>
              <p>
                Claim an encounter, then start the consultation to edit clinical
                notes.
              </p>
            </div>
          ) : (
            <>
              <div className="doctor-opd-context-bar">
              <header className="doctor-opd-workspace-header">
                <div>
                  <span className="doctor-opd-eyebrow">
                    PATIENT #{selected.patientId} · ENCOUNTER #
                    {selected.patientVisitId}
                  </span>
                  <h3 ref={encounterHeading} tabIndex={-1}>{selected.patientName}</h3>
                  <p>
                    {selected.patientAge} yrs · {selected.patientGender} ·{" "}
                    {selected.patientMobile}
                  </p>
                </div>
                {selected.emergencyPriority && (
                  <span className="doctor-opd-priority">
                    Emergency priority
                  </span>
                )}
              </header>
              <p className="doctor-encounter-summary">{selected.status.replaceAll("_", " ").toLowerCase()} · Checked in {formatClinicCheckIn(selected.checkedInAt)}</p>
              {intake && <p className="doctor-encounter-summary">
                BP {display(intake.intake.bpSystolic)}/{display(intake.intake.bpDiastolic)} mmHg · Pulse {display(intake.intake.pulseRate)} bpm · SpO₂ {display(intake.intake.oxygenSaturation)}% · Allergies {display(intake.intake.allergies)}
              </p>}
              {selected.status !== "CONSULTATION_SIGNED" && (
                <div className="doctor-selected-actions">
                  {selected.status === "WAITING" && <button type="button" disabled={busy || pendingQueueActions.has(selected.queueEntryId)}
                    onClick={() => void action(selected.queueEntryId, claimDoctorEncounter, "Encounter claimed.")}>Claim</button>}
                  {selected.status === "CLAIMED" && <button type="button" disabled={busy || pendingQueueActions.has(selected.queueEntryId)}
                    onClick={() => void action(selected.queueEntryId, startDoctorConsultation, "Consultation started.")}>Start</button>}
                  {selected.status === "IN_CONSULTATION" && <button type="button" disabled={busy || pendingQueueActions.has(selected.queueEntryId)}
                    onClick={() => void action(selected.queueEntryId, holdDoctorConsultation, "Consultation placed on hold.")}>Hold</button>}
                  {selected.status === "ON_HOLD" && <button type="button" disabled={busy || pendingQueueActions.has(selected.queueEntryId)}
                    onClick={() => void action(selected.queueEntryId, resumeDoctorConsultation, "Consultation resumed.")}>Resume</button>}
                </div>
              )}
              <nav className="workspace-section-nav" aria-label="Encounter sections">
                {(Object.keys(workspaceSections) as (keyof typeof workspaceSections)[]).map((key) => (
                  <button key={key} type="button" aria-pressed={workspaceSection === key} onClick={() => setWorkspaceSection(key)}>
                    {workspaceSections[key]}
                  </button>
                ))}
              </nav>
              {dirty && <p className="workspace-draft-state" role="status">Unsaved changes in this encounter</p>}
              </div>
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
              <div className="workspace-clinical-context" hidden={workspaceSection !== "context"}>
              <details className="doctor-opd-panel" open>
                <summary>Nursing handoff</summary>
                {intake ? (
                  <>
                    <p className="doctor-opd-nurse-meta">
                      Nurse {intake.nurseName} (Staff #{intake.nurseStaffId}) ·
                      handed off {formatClinicCheckIn(intake.handoffAt)}
                    </p>
                    <div className="doctor-opd-vitals">
                      <span>
                        Blood pressure
                        <strong>
                          {display(intake.intake.bpSystolic)}/
                          {display(intake.intake.bpDiastolic)} mmHg
                        </strong>
                      </span>
                      <span>
                        Pulse
                        <strong>{display(intake.intake.pulseRate)} bpm</strong>
                      </span>
                      <span>
                        Temperature
                        <strong>
                          {display(intake.intake.temperatureC)} °C
                        </strong>
                      </span>
                      <span>
                        Respiratory
                        <strong>
                          {display(intake.intake.respiratoryRate)} /min
                        </strong>
                      </span>
                      <span>
                        SpO₂
                        <strong>
                          {display(intake.intake.oxygenSaturation)}%
                        </strong>
                      </span>
                      <span>
                        Height / weight
                        <strong>
                          {display(intake.intake.heightCm)} cm /{" "}
                          {display(intake.intake.weightKg)} kg
                        </strong>
                      </span>
                      <span>
                        BMI<strong>{display(intake.intake.bmi)}</strong>
                      </span>
                    </div>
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
              <details className="doctor-opd-panel">
                <summary>
                  Relevant patient history (up to 20 prior clinical visits)
                </summary>
                {history.length === 0 ? (
                  <p>No prior clinical history was found for this patient.</p>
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
                <header>
                  <div>
                    <span className="doctor-opd-eyebrow">CONSULTATION</span>
                    <h4>Clinical record</h4>
                  </div>
                  <span
                    className={`doctor-opd-status ${(consultation?.consultationStatus || "draft").toLowerCase()}`}
                  >
                    {consultation?.consultationStatus || (consultation ? "DRAFT" : "Unavailable")}
                  </span>
                </header>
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
                          disabled={busy || !addendumText.trim()}
                        >
                          Addendum
                        </button>
                      </form>
                    </div>
                  </>
                ) : (
                  <form onSubmit={(event) => void saveDraft(event)}>
                    <div className="doctor-opd-form-grid">
                      {(
                        [
                          ["chiefComplaints", "Presenting complaints"],
                          ["presentIllness", "History of present illness"],
                          ["generalExamination", "General examination"],
                          ["diagnosis", "Diagnosis (required to sign)"],
                          ["assessment", "Assessment"],
                          ["treatmentPlan", "Treatment plan"],
                          ["doctorNotes", "Doctor notes"],
                        ] as const
                      ).map(renderClinicalField)}
                    </div>
                    <details className="doctor-optional-exams">
                      <summary>Optional system examinations</summary>
                      <div className="doctor-opd-form-grid">
                        {([
                          ["heartExamination", "Heart examination"],
                          ["lungsExamination", "Lungs examination"],
                          ["abdomenExamination", "Abdominal examination"],
                          ["rectalExamination", "Rectal examination"],
                        ] as const).map(renderClinicalField)}
                      </div>
                    </details>
                    {orderDraftActive && <p role="status">Save or clear pending clinical order edits before signing.</p>}
                    <div className="doctor-opd-form-actions">
                      <button
                        type="submit"
                        className="button-secondary"
                        disabled={
                          busy ||
                          !["IN_CONSULTATION", "ON_HOLD"].includes(
                            selected.status,
                          )
                        }
                      >
                        Save draft
                      </button>
                      <button
                        type="button"
                        className="button-primary"
                        onClick={() => void sign()}
                        disabled={
                          busy || orderDraftActive ||
                          selected.status !== "IN_CONSULTATION" ||
                          !draft.diagnosis.trim()
                        }
                      >
                        Review & sign
                      </button>
                    </div>
                  </form>
                )}
              </section>
              <section className="doctor-opd-panel" hidden={workspaceSection !== "orders"}>
                <ClinicalOrdersPanel
                  key={selected.queueEntryId}
                  queueEntryId={selected.queueEntryId}
                  encounterStatus={selected.status}
                  onDraftActivity={setOrderDraftActive}
                />
              </section>
            </>
          )}
        </section>
      </div>
    </section>
  );
}
export default DoctorOpdWorkspace;
