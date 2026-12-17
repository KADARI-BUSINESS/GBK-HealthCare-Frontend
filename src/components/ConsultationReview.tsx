import { useEffect, useState, type ReactNode } from "react";
import { listInvestigations, listPrescriptions, listReferrals, type Investigation, type Prescription, type Referral } from "../api/clinicalOrders";
import type { ConsultationDraft, DoctorOpdQueueItem } from "../api/doctorOpd";
import type { FollowUpPlan } from "../api/nextFollowUp";
import { formatClinicDate } from "./common/clinicCalendarDate";
import ConsultationDialog from "./ConsultationDialog";
import PrescriptionDetails, { RecordedValue } from "./PrescriptionDetails";
import { resolvePrescriptionVersions, canSignDraft, prescriptionVersionLabel } from "../api/prescriptionVersions";
import { prescriptionReviewRecords } from "../api/prescriptionWorkspace";

const recordFields = [
  ["chiefComplaints", "Patient complaints"],
  ["generalExamination", "Examination findings"],
  ["diagnosis", "Diagnosis"],
  ["treatmentPlan", "Treatment & advice"],
] as const satisfies readonly (readonly [keyof ConsultationDraft, string])[];
const optionalFields = [
  ["presentIllness", "History of present illness"], ["assessment", "Clinical assessment"],
  ["heartExamination", "Heart examination"], ["lungsExamination", "Lungs examination"],
  ["abdomenExamination", "Abdominal examination"], ["rectalExamination", "Rectal examination"],
  ["doctorNotes", "Additional notes"],
] as const satisfies readonly (readonly [keyof ConsultationDraft, string])[];

export type ReviewedOrders = { prescriptions: Prescription[]; investigations: Investigation[]; referrals: Referral[] };

type Orders = {
  prescriptions: Prescription[] | null;
  investigations: Investigation[] | null;
  referrals: Referral[] | null;
};

function ReviewSectionHeading({ label, icon, count }: { label: string; icon: "clinical" | "vitals" | "followup" | "orders"; count?: number }) {
  const path = icon === "clinical" ? "M8 3h8v4H8z M8 5H5v16h14V5h-3 M8 11h8 M8 15h5"
    : icon === "vitals" ? "M3 12h5l2-5 4 10 2-5h5 M3 8C3 3 9 2 12 6c3-4 9-3 9 2 M5 16l7 6 7-6"
    : icon === "followup" ? "M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18 M8 15h4"
    : "M4 5h16v15H4z M8 9h8 M8 13h8 M8 17h5";
  return <header className="signature-review-section-heading">
    <span className="signature-review-section-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg></span>
    <h3>{label}</h3>
    {count !== undefined && <span className="signature-review-count" aria-label={`${count} recorded`}>{count}</span>}
  </header>;
}

function ReviewOrders({ label, loading, count, children }: {
  label: string;
  loading: boolean;
  count: number | undefined;
  children: ReactNode;
}) {
  return <section className="consultation-review-section">
    <ReviewSectionHeading label={label} icon="orders" count={loading ? undefined : count} />
    {loading ? <p role="status">Loading {label.toLowerCase()}...</p> :
      count === undefined ? <p role="status">Could not load {label.toLowerCase()}.</p> :
      count === 0 ? <p>None recorded.</p> : children}
  </section>;
}

export default function ConsultationReview({ encounter, draft, vitals, allergies, missingVitals = [], followUpPlan, busy, error, onDismiss, onConfirm }: {
  encounter: DoctorOpdQueueItem;
  draft: ConsultationDraft;
  vitals: ReactNode;
  allergies: string | null | undefined;
  missingVitals?: string[];
  followUpPlan: FollowUpPlan;
  busy: boolean;
  error: string;
  onDismiss: () => void;
  onConfirm: (orders: ReviewedOrders) => void;
}) {
  const [orders, setOrders] = useState<Orders | null>(null);

  useEffect(() => {
    let active = true;
    const id = encounter.queueEntryId;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const { signal } = controller;
    void Promise.allSettled([listPrescriptions(id, signal), listInvestigations(id, signal), listReferrals(id, signal)])
      .then(([prescriptions, investigations, referrals]) => {
        window.clearTimeout(timeout);
        if (active) setOrders({
          prescriptions: prescriptions.status === "fulfilled" && Array.isArray(prescriptions.value) ? prescriptions.value : null,
          investigations: investigations.status === "fulfilled" && Array.isArray(investigations.value) ? investigations.value : null,
          referrals: referrals.status === "fulfilled" && Array.isArray(referrals.value) ? referrals.value : null,
        });
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [encounter.queueEntryId]);

  const loading = orders === null;
  const reviewPrescriptions = orders?.prescriptions?.filter(p => p.status !== "DISCARDED");
  const draftCount = reviewPrescriptions?.filter((prescription) => prescription.status === "DRAFT").length ?? 0;
  const draftPrescriptions = draftCount > 0;
  const currentVersion = resolvePrescriptionVersions(reviewPrescriptions ?? []);
  const versionProblem = Boolean(reviewPrescriptions && (currentVersion.ambiguous
    || reviewPrescriptions.some(p => p.status === "DRAFT" && !canSignDraft(p, reviewPrescriptions))));
  // Review only the prescription that will be used. Keep the complete fetched
  // list in ReviewedOrders so the existing stale-review check is unchanged.
  const visibleReviewPrescriptions = prescriptionReviewRecords(reviewPrescriptions, currentVersion.current, versionProblem);
  const recordedOptional = optionalFields.filter(([key]) => draft[key]?.trim());
  const missing = recordFields.filter(([key]) => !draft[key]?.trim()).map(([, label]) => label);
  const ordersUnavailable = !loading && (!orders?.prescriptions || !orders?.investigations || !orders?.referrals);

  const initials = encounter.patientName.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "P";

  return <ConsultationDialog title="Review & complete consultation" variant="review" presentation="signature-review" busy={busy} onDismiss={onDismiss}
    actions={<>
      <div className="signature-review-footer-status" role="status">
        {busy ? "Completing consultation…" : loading ? "Verifying clinical orders…" : ordersUnavailable ? "Clinical orders unavailable" : draftCount > 1 ? "Resolve prescription drafts before signing" : versionProblem ? "Prescription version requires review" : ""}
      </div>
      <button type="button" className="button-secondary" disabled={busy} onClick={onDismiss}>Return to editing</button>
      <button type="button" className="button-primary" disabled={busy || loading || ordersUnavailable || draftCount > 1 || versionProblem} onClick={() => { if (orders?.prescriptions && orders.investigations && orders.referrals) onConfirm({ prescriptions: orders.prescriptions, investigations: orders.investigations, referrals: orders.referrals }); }}>
        {!busy && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>}
        {busy ? "Completing…" : "Confirm & complete"}
      </button>
    </>}>
    <div className="consultation-review-content">
      <section className="consultation-review-identity signature-review-patient" aria-label="Patient identity">
        <div className="signature-review-person">
          <span className="signature-review-avatar" aria-hidden="true">{initials}</span>
          <div><strong>{encounter.patientName}</strong><p>
            {encounter.patientAge != null ? `${encounter.patientAge} yrs` : "Age not recorded"}
            {encounter.patientGender && <> &middot; {encounter.patientGender}</>}
          </p></div>
        </div>
        <dl className="signature-review-patient-meta">
          <div><dt>Patient ID</dt><dd>#{encounter.patientId}</dd></div>
          <div><dt>Visit ID</dt><dd>#{encounter.patientVisitId}</dd></div>
        </dl>
        {encounter.emergencyPriority && <span className="signature-review-emergency">Emergency priority</span>}
      </section>
      <div className="signature-review-signing-note"><span className="signature-review-note-icon" aria-hidden="true">i</span><p>Review the medicines and consultation details. Confirming signs any saved prescription draft and completes the consultation.</p></div>
      {error && <p className="doctor-opd-error" role="alert">{error}</p>}
      {(missing.length > 0 || missingVitals.length > 0 || !allergies?.trim() || !vitals) && <div className="doctor-completion-warning signature-review-warning" role="status">
        <span className="signature-review-warning-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 2 20h20L12 3z M12 9v5 M12 17v.1" /></svg></span>
        <div><strong>Information not recorded or unavailable</strong><p>{[...missing, ...missingVitals, ...(!allergies?.trim() ? ["Allergies"] : []), ...(!vitals ? ["Nursing handoff"] : [])].join(" · ")}</p><p className="signature-review-warning-caution">Review before signing; missing information is not evidence of normal findings.</p></div>
      </div>}
      {ordersUnavailable && <p className="doctor-opd-error" role="alert">Clinical orders could not be verified. Return to editing and reopen review to retry before signing.</p>}
      {versionProblem && <p className="doctor-opd-error" role="alert">Prescription version cannot be verified. Return to editing and resolve the prescription history or draft before signing.</p>}
      {draftCount > 1 ? <div className="doctor-completion-warning" role="alert"><strong>Multiple prescription drafts</strong><p>Return to editing and resolve the drafts individually before completing this consultation.</p></div> : draftPrescriptions && !versionProblem && <p className="consultation-review-notice">{currentVersion.current ? "The updated prescription will become current when you confirm." : "Your prescription draft will be signed when you confirm."}</p>}
      <div className="signature-review-summary-grid">
        <div className="signature-review-support">
          <section className="consultation-review-section signature-review-clinical">
            <ReviewSectionHeading label="Clinical summary" icon="clinical" />
            <dl className="consultation-review-fields signature-review-field-sheet">
              {recordFields.map(([key, label]) => <div key={key} className={key === "diagnosis" ? "signature-review-diagnosis" : undefined}>
                <dt>{label}</dt><dd className={!draft[key]?.trim() ? "signature-review-missing" : undefined}><RecordedValue value={draft[key]?.trim() ? draft[key] : null} /></dd>
              </div>)}
            </dl>
            {recordedOptional.length > 0 && <details className="doctor-simple-details" open><summary>Additional recorded clinical details ({recordedOptional.length})</summary><dl className="consultation-review-fields signature-review-field-sheet">{recordedOptional.map(([key, label]) => <div key={key}><dt>{label}</dt><dd><RecordedValue value={draft[key]} /></dd></div>)}</dl></details>}
          </section>
          <section className="consultation-review-section signature-review-followup">
            <ReviewSectionHeading label="Follow-up" icon="followup" />
            {encounter.followUpId != null && <p>Linked appointment #{encounter.followUpId} &middot; <RecordedValue value={encounter.followUpDate} />
              {encounter.followUpStatus && <> &middot; {encounter.followUpStatus}</>}</p>}
            {followUpPlan.enabled ? <><p><strong>Next review: {formatClinicDate(followUpPlan.date)}</strong></p>
              {followUpPlan.notes.trim() && <p>{followUpPlan.notes.trim()}</p>}
              <p>Scheduled after signing; the result will be shown separately.</p></> : <p>No next follow-up planned.</p>}
          </section>
        </div>
        <div className="signature-review-support">
          <section className="consultation-review-section signature-review-vitals">
            <ReviewSectionHeading label="Nursing vitals & allergies" icon="vitals" />
            {vitals || <p className="signature-review-missing">Nursing handoff unavailable.</p>}
            <div className="signature-review-allergy"><strong>Allergies</strong><span className={!allergies?.trim() ? "signature-review-missing" : undefined}><RecordedValue value={allergies?.trim() ? allergies : null} /></span></div>
          </section>
        </div>
      </div>
      <div className={`consultation-review-orders${visibleReviewPrescriptions?.length === 0 && orders?.investigations?.length === 0 && orders?.referrals?.length === 0 ? " signature-review-orders-compact" : ""}`}>
        <ReviewOrders label={versionProblem ? "Prescriptions requiring review" : draftPrescriptions ? "Prescription to sign" : "Current prescription"} loading={loading} count={visibleReviewPrescriptions?.length}>
          {visibleReviewPrescriptions?.map((prescription) => <PrescriptionDetails key={prescription.id} prescription={prescription} versionLabel={prescriptionVersionLabel(prescription, reviewPrescriptions ?? [])} />)}
        </ReviewOrders>
        <div className="consultation-review-related">
          <ReviewOrders label="Investigations" loading={loading} count={orders?.investigations?.length}>
            <ul>{orders?.investigations?.map((item) => <li key={item.id}>
              <strong>{item.name}</strong>
              <p>{item.type} &middot; {item.priority} &middot; {item.status.replaceAll("_", " ")}</p>
              {item.indication && <p>{item.indication}</p>}
            </li>)}</ul>
          </ReviewOrders>
          <ReviewOrders label="Referrals" loading={loading} count={orders?.referrals?.length}>
            <ul>{orders?.referrals?.map((item) => <li key={item.id}>
              <strong>{item.specialty}</strong>
              <p>{item.priority} &middot; {item.status}{item.providerOrFacility && <> &middot; {item.providerOrFacility}</>}</p>
              <p>{item.clinicalReason}</p>
              {item.instructions && <p>{item.instructions}</p>}
            </li>)}</ul>
          </ReviewOrders>
        </div>
      </div>
    </div>
  </ConsultationDialog>;
}
