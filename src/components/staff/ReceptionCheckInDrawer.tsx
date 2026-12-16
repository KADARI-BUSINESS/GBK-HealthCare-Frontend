import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, FormEvent, KeyboardEvent, RefObject } from "react";
import type { CheckInDetails } from "./recentCheckInHistory";
import { checkInReceiptSlot, createReceptionCheckInAttempt, ReceptionRequestError } from "../../api/receptionCheckInAttempt";
import {
  createReceptionCheckIn,
  getScheduledFollowUps,
  searchReceptionPatients,
  type CheckInResult,
  type NewPatientDraft,
  type ReceptionDoctor,
  type ReceptionFollowUp,
  type ReceptionPatient,
} from "../../api/reception";

type Props = {
  staffId: number;
  patient: CheckInPatient | null;
  sourceFollowUp?: { followUpId: number; assignedDoctorId: number | null };
  visitDate: string;
  doctors: ReceptionDoctor[];
  doctorsLoading: boolean;
  doctorsError?: string;
  onRetryDoctors?: () => void;
  preferredDoctorId: number | null;
  trigger: HTMLElement;
  fallbackFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSuccess: (result: CheckInResult, details: CheckInDetails) => void;
};

export type CheckInPatient = Pick<ReceptionPatient, "patientId" | "fullName"> &
  Partial<Pick<ReceptionPatient, "mobileNumber" | "age" | "gender">>;

type VisitType = "NEW" | "FOLLOW_UP";
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const complaintLimit = 1000;
const complaintLimitLabel = complaintLimit.toLocaleString("en-IN");

function fieldError(field: Field) {
  if (field.name === "patientReportedComplaints" && field.value.length > complaintLimit) {
    return `Enter ${complaintLimitLabel} characters or fewer.`;
  }
  if (field.name === "fullName" && !field.value.trim()) return "Enter the patient's full name.";
  if (field.validity.patternMismatch) return "Enter a valid 10-digit Indian mobile number.";
  if (field.name === "age" && !field.validity.valid) return "Enter a whole-number age from 0 to 130.";
  if (field.validity.typeMismatch) return "Enter a valid email address.";
  if (field.validity.valueMissing) return "This field is required.";
  return field.validity.valid ? "" : field.validationMessage;
}

export default function ReceptionCheckInDrawer({
  staffId, patient, sourceFollowUp, visitDate, doctors, doctorsLoading, doctorsError, onRetryDoctors, preferredDoctorId, trigger, fallbackFocus, onClose, onSuccess,
}: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLInputElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const previousField = useRef<HTMLElement | null>(null);
  const errorNotice = useRef<HTMLParagraphElement>(null);
  const duplicateNotice = useRef<HTMLParagraphElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const followUpRequest = useRef<Promise<ReceptionFollowUp[]> | null>(null);
  const requestInFlight = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const [initialKey] = useState(() => crypto.randomUUID());
  const requestKey = useRef(initialKey);
  const duplicateCheckKey = useRef<string | null>(null);

  const [selected, setSelected] = useState(patient);
  const [draft, setDraft] = useState({
    fullName: "", age: "", gender: "" as NewPatientDraft["gender"] | "", visitDate, phone: "", email: "",
  });
  const [visitType, setVisitType] = useState<VisitType>(sourceFollowUp ? "FOLLOW_UP" : "NEW");
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<ReceptionFollowUp[] | null>(null);
  const [followUpId, setFollowUpId] = useState("");
  const [followUpError, setFollowUpError] = useState("");
  const [patientReportedComplaints, setPatientReportedComplaints] = useState("");
  const [emergencyPriority, setEmergencyPriority] = useState(false);
  const [emergencyNote, setEmergencyNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [closing, setClosing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attempt] = useState(() => createReceptionCheckInAttempt(createReceptionCheckIn, checkInReceiptSlot(staffId)));
  const [recovering, setRecovering] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [doctorUnavailable, setDoctorUnavailable] = useState(false);
  const [duplicates, setDuplicates] = useState<ReceptionPatient[]>([]);
  const defaultDoctor = doctors.find((doctor) => doctor.doctorId === sourceFollowUp?.assignedDoctorId)
    ?? doctors.find((doctor) => doctor.doctorId === preferredDoctorId) ?? doctors[0];
  const assignedDoctorId = doctorId ?? (defaultDoctor ? String(defaultDoctor.doctorId) : "");
  const isNew = selected === null;
  const blocked = submitting || closing;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const fallback = fallbackFocus.current;
    const root = document.documentElement;
    const originalOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    element.showModal();
    if (initialFocus.current) initialFocus.current.focus();
    else element.querySelector<HTMLElement>("select:not(:disabled)")?.focus();
    return () => {
      window.clearTimeout(closeTimer.current);
      element.close();
      root.style.overflow = originalOverflow;
      queueMicrotask(() => {
        if (element.open) return;
        const target = trigger.isConnected ? trigger : fallback;
        if (target?.isConnected) target.focus();
      });
    };
  }, [fallbackFocus, trigger]);

  useLayoutEffect(() => {
    if (!confirmDiscard) return;
    const frame = requestAnimationFrame(() => keepEditing.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [confirmDiscard]);

  useEffect(() => {
    if (!selected || visitType !== "FOLLOW_UP") return;
    let active = true;
    followUpRequest.current ??= getScheduledFollowUps(selected.patientId);
    void followUpRequest.current.then((items) => {
      if (!active) return;
      const options = sourceFollowUp ? items.filter((item) => item.followUpId === sourceFollowUp.followUpId) : items;
      setFollowUps(options);
      setFollowUpId(options[0] ? String(options[0].followUpId) : "");
    }).catch((cause) => {
      if (!active) return;
      setFollowUps([]);
      setFollowUpError(cause instanceof Error ? cause.message : "Could not load scheduled follow-ups.");
    });
    return () => { active = false; };
  }, [selected, sourceFollowUp, visitType]);

  useEffect(() => {
    if (error) errorNotice.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!submitting && !recovering) return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [submitting, recovering]);

  useEffect(() => {
    if (duplicates.length) duplicateNotice.current?.focus();
  }, [duplicates]);

  function finish(callback: () => void) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      callback();
      return;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(callback, 180);
  }

  function resumeEditing() {
    setConfirmDiscard(false);
    requestAnimationFrame(() => previousField.current?.focus());
  }

  function requestClose() {
    if (requestInFlight.current || blocked || attempt.hasUnconfirmedAttempt()) return;
    if (!dirty) {
      finish(onClose);
      return;
    }
    previousField.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmDiscard(true);
  }

  function handleEscape() {
    if (confirmDiscard && !closing) resumeEditing();
    else requestClose();
  }

  function handleDialogKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      handleEscape();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary",
    )].filter((element) => element.getClientRects().length > 0);
    const edge = event.shiftKey ? focusable[0] : focusable.at(-1);
    if (document.activeElement === edge || focusable.length === 0) {
      event.preventDefault();
      (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
    }
  }

  function change() {
    setDoctorUnavailable(false);
    requestKey.current = crypto.randomUUID();
    setDirty(true);
    setDuplicates([]);
  }

  function updateDraft<K extends keyof typeof draft>(name: K, value: (typeof draft)[K]) {
    change();
    setDraft((current) => ({ ...current, [name]: value }));
  }

  function validate(field: Field) {
    setFields((current) => ({ ...current, [field.name]: fieldError(field) }));
  }

  function inputFeedback(name: string, ...descriptionIds: string[]) {
    if (fields[name]) descriptionIds.push(`${titleId}-${name}-error`);
    return {
      "aria-labelledby": `${titleId}-${name}-label`,
      "aria-invalid": Boolean(fields[name]) || undefined,
      "aria-describedby": descriptionIds.join(" ") || undefined,
      onBlur: (event: FocusEvent<Field>) => {
        if (event.currentTarget.value || fields[name]) validate(event.currentTarget);
      },
      onInput: (event: FormEvent<Field>) => {
        if (fields[name]) validate(event.currentTarget);
      },
    };
  }

  function message(name: string) {
    return fields[name] && <span className="reception-field-error" id={`${titleId}-${name}-error`}>{fields[name]}</span>;
  }

  function selectExistingPatient(match: ReceptionPatient) {
    change();
    setSelected(match);
    setVisitType("NEW");
    setFields({});
    setError("");
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("[name=visitType]")?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInFlight.current || blocked || confirmDiscard) return;
    const retrying = attempt.hasUnconfirmedAttempt();
    if (!retrying) {
      if (doctorsLoading || !doctors.length || duplicates.length) return;
      const controls = [...event.currentTarget.querySelectorAll<Field>("input, select, textarea[name]")].filter((field) => field.willValidate);
      const validation = Object.fromEntries(controls.map((field) => [field.name, fieldError(field)]));
      setFields(validation);
      const firstInvalid = controls.find((field) => validation[field.name]);
      if (firstInvalid) {
        const disclosure = firstInvalid.closest("details");
        if (disclosure) disclosure.open = true;
        requestAnimationFrame(() => firstInvalid.focus());
        return;
      }
      if (visitType === "FOLLOW_UP" && !followUpId) return;
    }

    requestInFlight.current = true;
    setSubmitting(true);
    setError("");
    setDoctorUnavailable(false);
    const key = requestKey.current;
    try {
      if (!retrying && isNew && duplicateCheckKey.current !== key) {
        const matches = await searchReceptionPatients(draft.phone);
        const exactMatches = matches.filter((match) => match.mobileNumber.replace(/\D/g, "").slice(-10) === draft.phone);
        if (exactMatches.length) {
          setDuplicates(exactMatches);
          return;
        }
        duplicateCheckKey.current = key;
      }
      const result = await (retrying ? attempt.retry() : attempt.submit({
        encounterType: visitType, assignedDoctorId: Number(assignedDoctorId), requestKey: key,
        ...(selected ? { patientId: selected.patientId } : { newPatient: { ...draft, gender: draft.gender as NewPatientDraft["gender"], age: Number(draft.age), email: draft.email.trim() || undefined } }),
        ...(visitType === "FOLLOW_UP" ? { followUpId: Number(followUpId) } : {}),
        patientReportedComplaints: patientReportedComplaints.trim() || undefined,
        emergencyPriority, emergencyNote: emergencyPriority ? emergencyNote.trim() || undefined : undefined,
      }));
      setRecovering(false);
      const details: CheckInDetails = {
        confirmedAt: new Date().toISOString(),
        age: selected ? selected.age : Number(draft.age),
        gender: selected ? selected.gender : draft.gender as NewPatientDraft["gender"],
      };
      finish(() => onSuccess(result, details));
    } catch (cause) {
      const unconfirmed = attempt.hasUnconfirmedAttempt();
      setRecovering(unconfirmed);
      setDoctorUnavailable(!unconfirmed && cause instanceof ReceptionRequestError
        && cause.status === 422 && cause.code === "DOCTOR_UNAVAILABLE");
      setError(cause instanceof TypeError
        ? unconfirmed ? "Connection interrupted during check-in." : "Could not reach the server. Check your connection and try again."
        : cause instanceof Error ? cause.message : "Patient check-in failed. Try again.");
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <dialog ref={dialog} className="reception-drawer reception-premium-drawer reception-signature-drawer" data-mode={isNew ? "new" : "returning"} data-closing={closing || undefined}
      aria-labelledby={titleId} aria-describedby={descriptionId} onKeyDown={handleDialogKeys}
      onCancel={(event) => { event.preventDefault(); handleEscape(); }}>
      <form className="reception-drawer-form" noValidate onSubmit={(event) => void submit(event)}>
        <p className="reception-visually-hidden" role="status">{submitting ? "Submitting check-in…" : ""}</p>
        <header className="reception-drawer-header">
          <div className="signature-drawer-heading">
            <span className="signature-drawer-icon" aria-hidden="true"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M19 8v6m-3-3h6"/></svg></span>
            <div>
            <h2 id={titleId}>{confirmDiscard ? "Discard changes?" : isNew ? "New patient" : "Check in patient"}</h2>
            <p id={descriptionId}>{confirmDiscard ? "The information entered for this check-in will be cleared." : isNew ? "Register and check in" : "Review patient and visit details"}</p>
            </div>
          </div>
          {!confirmDiscard && <button type="button" className="reception-drawer-close" aria-label="Close check-in drawer" disabled={blocked || recovering} onClick={requestClose}>×</button>}
        </header>

        <div className="reception-drawer-body" hidden={confirmDiscard}>
          <fieldset className="reception-drawer-fields" disabled={blocked || recovering}>
            {isNew && <section className="reception-drawer-section" aria-label="Patient information">
              <h3>Patient details</h3>
              <div className="reception-fields">
                <label><span id={`${titleId}-fullName-label`}>Full name <span aria-hidden="true">*</span></span>
                  <input ref={initialFocus} name="fullName" value={draft.fullName} onChange={(event) => updateDraft("fullName", event.target.value)} placeholder="Enter full name" autoComplete="off" maxLength={120} required {...inputFeedback("fullName")} />
                  {message("fullName")}
                </label>
                <label><span id={`${titleId}-phone-label`}>Mobile number <span aria-hidden="true">*</span></span>
                  <input name="phone" type="tel" value={draft.phone} onChange={(event) => updateDraft("phone", event.target.value)} inputMode="numeric" placeholder="10-digit mobile" pattern="[6-9][0-9]{9}" maxLength={10} required {...inputFeedback("phone")} />
                  {message("phone")}
                </label>
                <label><span id={`${titleId}-age-label`}>Age <span aria-hidden="true">*</span></span>
                  <input name="age" type="number" value={draft.age} onChange={(event) => updateDraft("age", event.target.value)} min={0} max={130} step={1} required {...inputFeedback("age")} />
                  {message("age")}
                </label>
                <label><span id={`${titleId}-gender-label`}>Gender <span aria-hidden="true">*</span></span>
                  <select name="gender" value={draft.gender} onChange={(event) => updateDraft("gender", event.target.value as NewPatientDraft["gender"] | "")} required {...inputFeedback("gender")}>
                    <option value="">Select gender</option><option>Male</option><option>Female</option><option>Other</option>
                  </select>
                  {message("gender")}
                </label>
                <details className="reception-field-wide reception-premium-extra">
                  <summary>Additional details (optional)</summary>
                <label><span id={`${titleId}-email-label`}>Email (optional)</span>
                  <input name="email" type="email" value={draft.email} onChange={(event) => updateDraft("email", event.target.value)} maxLength={160} {...inputFeedback("email")} />
                  {message("email")}
                </label>
                </details>
              </div>
            </section>}

            {selected && <section className="reception-drawer-section" aria-label="Patient information">
              <div className="signature-patient-card">
                <span className="signature-patient-avatar" aria-hidden="true">{selected.fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "?"}</span>
                <div className="signature-patient-identity">
                  <strong>{selected.fullName}</strong>
                  <span>{[selected.age != null ? `${selected.age} years` : "", selected.gender].filter(Boolean).join(" · ") || "Demographics unavailable"}</span>
                  <span>Patient ID #{selected.patientId}{selected.mobileNumber ? ` · ${selected.mobileNumber}` : ""}</span>
                </div>
              </div>
            </section>}

            <section className="reception-drawer-section" aria-label="Visit information">
              <h3>Visit details</h3>
              <div className="reception-fields">
                {isNew && <label><span id={`${titleId}-visitDate-label`}>Visit date <span aria-hidden="true">*</span></span>
                  <input name="visitDate" type="date" value={draft.visitDate} onChange={(event) => updateDraft("visitDate", event.target.value)} required {...inputFeedback("visitDate")} />
                  {message("visitDate")}
                </label>}
                {isNew ? <div className="reception-premium-visit-type"><span>Visit type</span><strong>New visit</strong></div> : <div className="signature-visit-choice reception-field-wide" role="group" aria-label="Visit type">
                  <span>Visit type</span>
                  <div className="signature-segments">
                    {(["NEW", "FOLLOW_UP"] as const).map(type => <button key={type} type="button" name="visitType" aria-pressed={visitType === type} disabled={Boolean(sourceFollowUp)} onClick={() => {
                      if (visitType === type) return;
                      change();
                      followUpRequest.current = null;
                      setVisitType(type);
                      setFollowUps(null);
                      setFollowUpId("");
                      setFollowUpError("");
                    }}>{type === "NEW" ? "New visit" : "Follow-up"}</button>)}
                  </div>
                </div>}
                <label className="reception-field-wide"><span id={`${titleId}-doctorId-label`}>Assigned doctor <span aria-hidden="true">*</span></span>
                  <select name="doctorId" value={assignedDoctorId} onChange={(event) => { change(); setDoctorId(event.target.value); }} required {...inputFeedback("doctorId")}>
                    <option value="">{doctorsLoading ? "Loading Doctors…" : "Select an approved Doctor"}</option>
                    {doctors.map((doctor) => <option key={doctor.doctorId} value={doctor.doctorId}>{doctor.fullName}{doctor.specialization ? ` · ${doctor.specialization}` : ""}</option>)}
                  </select>
                  {message("doctorId")}
                </label>
                {visitType === "FOLLOW_UP" && <label className="reception-field-wide"><span id={`${titleId}-followUpId-label`}>Scheduled follow-up <span aria-hidden="true">*</span></span>
                  <select name="followUpId" value={followUpId} disabled={Boolean(sourceFollowUp)} onChange={(event) => { change(); setFollowUpId(event.target.value); }} required {...inputFeedback("followUpId")}>
                    <option value="">{followUps === null ? "Loading scheduled follow-ups…" : "Select the scheduled follow-up"}</option>
                    {followUps?.map((item) => <option key={item.followUpId} value={item.followUpId}>{item.followUpDate}</option>)}
                  </select>
                  {message("followUpId")}
                </label>}
                <label className="reception-field-wide">
                  <span id={`${titleId}-patientReportedComplaints-label`}>Patient-reported complaints (optional)</span>
                  <textarea className="reception-complaint-input" name="patientReportedComplaints" rows={2} maxLength={complaintLimit}
                    value={patientReportedComplaints} onChange={(event) => { change(); setPatientReportedComplaints(event.target.value); }}
                    placeholder="Reason for today’s visit"
                    {...inputFeedback("patientReportedComplaints", `${titleId}-complaint-help`, `${titleId}-complaint-count`)} />
                  <span className="reception-complaint-meta">
                    <small id={`${titleId}-complaint-help`}>Record what the patient reports, not a clinical diagnosis.</small>
                    <small id={`${titleId}-complaint-count`} className="reception-complaint-count" hidden={patientReportedComplaints.length === 0}>
                      {patientReportedComplaints.length.toLocaleString("en-IN")} / {complaintLimitLabel} characters
                    </small>
                  </span>
                  {message("patientReportedComplaints")}
                </label>
              </div>
              {followUpError && <p className="reception-field-error" role="alert">{followUpError}</p>}
              {visitType === "FOLLOW_UP" && followUps?.length === 0 && !followUpError && <p className="reception-empty" role="status">
                {sourceFollowUp ? "This follow-up is no longer available for check-in. Close the drawer and refresh follow-ups." : "No unlinked scheduled follow-ups are available for this patient."}
              </p>}
              {!doctorsLoading && doctorsError && <div className="reception-inline-warning" role="alert">
                <p>Could not load Doctors. {doctorsError}</p>
                {onRetryDoctors && <button type="button" className="reception-secondary-button" onClick={onRetryDoctors}>Retry loading Doctors</button>}
              </div>}
              {!doctorsLoading && !doctorsError && doctors.length === 0 && <p className="reception-inline-warning" role="alert">No approved and enabled Doctors are available. Ask an administrator to review Doctor status.</p>}
              <label className="reception-emergency-toggle">
                <input type="checkbox" checked={emergencyPriority} onChange={(event) => { change(); setEmergencyPriority(event.target.checked); }} />
                <span><strong>Emergency priority</strong><small>Prioritize in the nursing queue.</small></span>
              </label>
              {emergencyPriority && <label className="reception-emergency-note">Emergency note (optional)
                <textarea value={emergencyNote} onChange={(event) => { change(); setEmergencyNote(event.target.value); }} rows={3} maxLength={1500} placeholder="Briefly describe the urgent concern" />
              </label>}
            </section>
          </fieldset>
          {duplicates.length > 0 && <div className="reception-duplicate-notice">
            <p ref={duplicateNotice} tabIndex={-1} role="alert">This mobile number matches an existing record. Use that record if it belongs to this patient.</p>
            <ul>{duplicates.map((match) => <li key={match.patientId}>
              <span><strong>{match.fullName}</strong> · ID {match.patientId}</span>
              <button type="button" className="reception-secondary-button" disabled={blocked} aria-label={`Use existing record for ${match.fullName}, patient ID ${match.patientId}`}
                onClick={() => selectExistingPatient(match)}>Use existing record</button>
            </li>)}</ul>
          </div>}
        </div>

        <footer className="reception-drawer-footer">
          {!confirmDiscard && (error || recovering) && <p ref={errorNotice} tabIndex={-1} className="reception-drawer-error" role="alert">
            {recovering && <>Check-in is unconfirmed. Retry the same check-in. You can also check for a receipt after reloading this tab. If it remains unconfirmed, ask your clinic administrator to reconcile it. </>}
            {error}
          </p>}
          {!confirmDiscard && doctorUnavailable && !recovering && onRetryDoctors && <button
            type="button" className="reception-secondary-button" disabled={blocked || doctorsLoading}
            onClick={() => {
              change();
              setDoctorId("");
              setError("");
              onRetryDoctors();
              requestAnimationFrame(() => dialog.current?.querySelector<HTMLSelectElement>("[name=doctorId]")?.focus());
            }}>Refresh Doctor list</button>}
          <div className="reception-form-actions">
            {confirmDiscard ? <>
              <button type="button" ref={keepEditing} className="reception-primary-button" disabled={closing} onClick={resumeEditing}>Keep editing</button>
              <button type="button" className="reception-cancel" disabled={closing} onClick={() => finish(onClose)}>Discard changes</button>
            </> : <>
              <button type="button" className="reception-cancel" disabled={blocked || recovering} onClick={requestClose}>Cancel</button>
              {duplicates.length > 0
                ? <button type="button" className="reception-secondary-button" disabled={blocked} onClick={() => {
                  duplicateCheckKey.current = requestKey.current;
                  setDuplicates([]);
                  requestAnimationFrame(() => submitButton.current?.focus());
                }}>Different patient</button>
                : <button ref={submitButton} type="submit" className="reception-primary-button" disabled={blocked || (!recovering && (doctorsLoading || !doctors.length || (visitType === "FOLLOW_UP" && (!followUps?.length || Boolean(followUpError)))))}>
                  {submitting ? "Checking in…" : recovering ? "Retry same check-in" : isNew ? "Register & check in" : "Confirm check-in"}
                </button>}
            </>}
          </div>
        </footer>
      </form>
    </dialog>
  );
}
