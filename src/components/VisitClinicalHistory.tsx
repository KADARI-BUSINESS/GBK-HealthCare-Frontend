import type { PatientVisit } from "./PatientHistoryWorkspace";
import { recordedVisitVitals } from "./visitHistoryData";
import { formatClinicCheckIn } from "./staff/queueTime";
import { formatClinicDate } from "./common/clinicCalendarDate";
import "./VisitClinicalHistory.css";

function readableStatus(value: string) {
  return value.toLowerCase().replace(/_/g, " ").replace(/^./, character => character.toUpperCase());
}

export default function VisitClinicalHistory({ visit, section = "all" }: { visit: PatientVisit; section?: "all" | "nursing" | "orders" }) {
  const history = visit.clinicalHistory;
  const intake = history?.nursingIntake;
  const vitals = recordedVisitVitals(visit);
  const cards = [
    { label: "Blood pressure", value: vitals.systolic != null || vitals.diastolic != null ? `${vitals.systolic ?? "—"}/${vitals.diastolic ?? "—"}` : null, unit: "mmHg", path: "M3 12h4l2-5 4 10 2-5h6" },
    { label: "Pulse", value: vitals.pulse, unit: "bpm", path: "M12 20 4 12a4 4 0 0 1 6-6l2 2 2-2a4 4 0 0 1 6 6z" },
    { label: "Temperature", value: vitals.temperature, unit: "°F", path: "M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8" },
    { label: "Oxygen saturation", value: vitals.oxygen, unit: "%", path: "M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z" },
    { label: "Respiratory rate", value: vitals.respiration, unit: "breaths/min", path: "M12 4v8m0 0-3 3m3-3 3 3M8 8c-3 2-5 7-4 11 2 1 6 0 6-3m6-8c3 2 5 7 4 11-2 1-6 0-6-3" },
    { label: "Height", value: vitals.height, unit: "cm", path: "M8 3h8v18H8zM8 7h4M8 12h4M8 17h4" },
    { label: "Weight", value: vitals.weight, unit: "kg", path: "M4 5h16v14H4zM8 11a4 4 0 0 1 8 0m-4 0 2-2" },
    { label: "BMI", value: vitals.bmi, unit: "kg/m²", path: "M5 4h14v16H5zM8 8h8M8 12h2m4 0h2m-8 4h2m4 0h2" },
  ];
  const recorded = cards.some(card => card.value != null);
  const confirmation = !history ? "Recorded vitals are unavailable."
    : history.nursingIntakePending ? "Nursing vitals are unavailable until handoff."
    : "No vitals recorded for this visit.";
  const recordingDate = intake && formatClinicDate(intake.recordedAt);
  const recordingTime = intake?.recordedAt.split("T")[1]?.slice(0, 5);

  return <div className="visit-clinical-history">
    {section !== "orders" && <><section aria-label="Recorded Vital Signs">
      <h4>Recorded Vital Signs</h4>
      {intake && <p className="visit-vitals-meta">Nursing handoff · Revision {intake.revision}
        {recordingDate && ` · ${recordingDate}`}{recordingTime && ` at ${recordingTime} IST`}
        {history?.nurseName && ` · ${history.nurseName}`}</p>}
      {intake?.sharedVitalsOrigin && <p className="visit-vitals-meta">
        Shared from original visit #{intake.sharedVitalsOrigin.visitId} · original intake signed {formatClinicCheckIn(intake.sharedVitalsOrigin.signedAt)}
        {" · Staff #"}{intake.sharedVitalsOrigin.nurseStaffId}. Not newly measured at this handoff.
      </p>}
      {recorded && !intake && <p className="visit-vitals-meta">Visit measurements</p>}
      {!recorded ? <p className="visit-vitals-meta">{confirmation}</p> :
        <dl className="visit-vital-card-grid">{cards.map(card => <div key={card.label}>
          <dt><svg viewBox="0 0 24 24" aria-hidden="true"><path d={card.path}/></svg>{card.label}</dt>
          <dd>{card.value == null ? <span className="visit-vitals-meta">Not recorded</span> : <>{card.value} <small>{card.unit}</small></>}</dd>
        </div>)}</dl>}
    </section>
    {history && <section aria-label="Consultation and nursing">
        <h4>Consultation and nursing</h4>
        <dl className="clinical-detail-grid">
          <div><dt>Patient-reported complaint</dt><dd>{history.patientReportedComplaints || "Not recorded"}</dd></div>
          {history.consultationStatus && <div><dt>Consultation status</dt><dd>{readableStatus(history.consultationStatus)}</dd></div>}
          {!visit.consultationRestricted && <>
            <div><dt>Assessment</dt><dd>{history.assessment || "—"}</dd></div>
            <div><dt>Doctor notes</dt><dd>{history.doctorNotes || "—"}</dd></div>
          </>}
          {history.checkoutStatus && <div><dt>Checkout status</dt><dd>{readableStatus(history.checkoutStatus)}</dd></div>}
          {intake && <>
            <div><dt>Allergies</dt><dd>{intake.allergies || "Not recorded"}</dd></div>
            <div><dt>Nursing notes</dt><dd>{intake.nursingNotes || "Not recorded"}</dd></div>
            <div><dt>Medication reconciliation</dt><dd>{intake.medicationReconciliation || "Not recorded"}</dd></div>
          </>}
        </dl>
        {!intake && <p className="visit-vitals-meta">No signed nursing intake on file for this visit.</p>}
      </section>}
    </>}
    {section !== "nursing" && <>
      {!history && <p className="visit-vitals-meta">Prescription and investigation history unavailable for this visit.</p>}
      {history && history.prescriptions.length === 0 && history.investigations.length === 0 && <p className="visit-vitals-meta">No signed prescriptions or investigations recorded in this visit history.</p>}
      {history && history.prescriptions.length > 0 && <section>
        <h4>Signed prescriptions</h4>
        {history.prescriptions.map(prescription => <details key={prescription.id}>
          <summary>Revision {prescription.revision}{prescription.signedAt && ` · ${formatClinicDate(prescription.signedAt)}`}</summary>
          {prescription.notes && <p>{prescription.notes}</p>}
          <ul>{prescription.items.map(item => <li key={item.id}>
            <strong>{item.medicineName}</strong> · {[item.dosage, item.route, item.frequency, item.duration].filter(Boolean).join(" · ")}
            {item.quantity != null && ` · Quantity ${item.quantity}`}
            {item.startDate && ` · Starts ${formatClinicDate(item.startDate)}`}
            {item.instructions && <p>{item.instructions}</p>}
          </li>)}</ul>
        </details>)}
      </section>}
      {history && history.investigations.length > 0 && <section>
        <h4>Investigations</h4>
        <ul>{history.investigations.map(order => <li key={order.id}><strong>{order.name}</strong> · {readableStatus(order.type)} · {readableStatus(order.status)}{order.indication && <p>{order.indication}</p>}</li>)}</ul>
      </section>}
    </>}
  </div>;
}
