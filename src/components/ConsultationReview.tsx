import { useEffect, useState, type ReactNode } from "react";
import { listInvestigations, listPrescriptions, listReferrals, type Investigation, type Prescription, type Referral } from "../api/clinicalOrders";
import type { ConsultationDraft, DoctorOpdQueueItem } from "../api/doctorOpd";
import type { FollowUpPlan } from "../api/nextFollowUp";
import { formatClinicDate } from "./common/clinicCalendarDate";
import ConsultationDialog from "./ConsultationDialog";
import PrescriptionDetails, { RecordedValue } from "./PrescriptionDetails";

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

function ReviewOrders({ label, loading, count, children }: {
  label: string;
  loading: boolean;
  count: number | undefined;
  children: ReactNode;
}) {
  return <section className="consultation-review-section">
    <h3>{label}</h3>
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
  const draftCount = orders?.prescriptions?.filter((prescription) => prescription.status === "DRAFT").length ?? 0;
  const draftPrescriptions = draftCount > 0;
  const recordedOptional = optionalFields.filter(([key]) => draft[key]?.trim());
  const missing = recordFields.filter(([key]) => !draft[key]?.trim()).map(([, label]) => label);
  const ordersUnavailable = !loading && (!orders?.prescriptions || !orders?.investigations || !orders?.referrals);

  return <ConsultationDialog title="Review & complete consultation" variant="review" busy={busy} onDismiss={onDismiss}
    actions={<>
      <button type="button" className="button-secondary" disabled={busy} onClick={onDismiss}>Return to editing</button>
      <button type="button" className="button-primary" disabled={busy || loading || ordersUnavailable || draftCount > 1} onClick={() => { if (orders?.prescriptions && orders.investigations && orders.referrals) onConfirm({ prescriptions: orders.prescriptions, investigations: orders.investigations, referrals: orders.referrals }); }}>
        {busy ? "Completing…" : "Confirm & complete"}
      </button>
    </>}>
    <div className="consultation-review-content">
      <section className="consultation-review-identity" aria-label="Patient identity">
        <strong>{encounter.patientName}</strong>
        <p>Patient #{encounter.patientId} &middot; Visit #{encounter.patientVisitId}
          {encounter.patientAge != null && <> &middot; {encounter.patientAge} yrs</>}
          {encounter.patientGender && <> &middot; {encounter.patientGender}</>}
          {encounter.emergencyPriority && <> &middot; Emergency priority</>}</p>
      </section>
      <p className="consultation-review-notice">Confirming approves the reviewed prescription (if unsigned) and clinical record for signing. The prescription is signed first, then the consultation. Signed records are read-only; use an addendum for clinical corrections.</p>
      {error && <p className="doctor-opd-error" role="alert">{error}</p>}
      {(missing.length > 0 || missingVitals.length > 0 || !allergies?.trim() || !vitals) && <div className="doctor-completion-warning" role="status"><strong>Information not recorded or unavailable</strong><p>{[...missing, ...missingVitals, ...(!allergies?.trim() ? ["Allergies"] : []), ...(!vitals ? ["Nursing handoff"] : [])].join(" · ")}. Review before signing; missing information is not evidence of normal findings.</p></div>}
      {ordersUnavailable && <p className="doctor-opd-error" role="alert">Clinical orders could not be verified. Return to editing and reopen review to retry before signing.</p>}
      {draftCount > 1 ? <div className="doctor-completion-warning" role="alert"><strong>Multiple prescription drafts</strong><p>Return to editing and resolve the drafts individually before completing this consultation.</p></div> : draftPrescriptions && <p className="consultation-review-notice">One saved prescription draft will be signed on confirmation. Review all medicines and instructions below.</p>}
      <section className="consultation-review-section">
        <h3>Nursing vitals &amp; allergies</h3>
        {vitals ? <>{vitals}<p><strong>Allergies</strong> <RecordedValue value={allergies} /></p></> :
          <p>Nursing handoff unavailable.</p>}
      </section>
      <section className="consultation-review-section">
        <h3>Clinical summary</h3>
        <dl className="consultation-review-fields">
          {recordFields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd><RecordedValue value={draft[key]} /></dd></div>)}
        </dl>
        {recordedOptional.length > 0 && <details className="doctor-simple-details" open><summary>Additional recorded clinical details ({recordedOptional.length})</summary><dl className="consultation-review-fields">{recordedOptional.map(([key, label]) => <div key={key}><dt>{label}</dt><dd><RecordedValue value={draft[key]} /></dd></div>)}</dl></details>}
      </section>
      <section className="consultation-review-section">
            <h3>Follow-up</h3>
            {encounter.followUpId != null && <p>Linked appointment #{encounter.followUpId} &middot; <RecordedValue value={encounter.followUpDate} />
              {encounter.followUpStatus && <> &middot; {encounter.followUpStatus}</>}</p>}
            {followUpPlan.enabled ? <><p><strong>Next review: {formatClinicDate(followUpPlan.date)}</strong></p>
              {followUpPlan.notes.trim() && <p>{followUpPlan.notes.trim()}</p>}
              <p>Scheduled after signing; the result will be shown separately.</p></> : <p>No next follow-up planned.</p>}
      </section>
      <div className="consultation-review-orders">
        <ReviewOrders label="Prescriptions" loading={loading} count={orders?.prescriptions?.length}>
          {draftPrescriptions && <p className="consultation-review-notice">The saved draft shown below will be signed before the consultation.</p>}
          {orders?.prescriptions?.map((prescription) => <PrescriptionDetails key={prescription.id} prescription={prescription} />)}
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
