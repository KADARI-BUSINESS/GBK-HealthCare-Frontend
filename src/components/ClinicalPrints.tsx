import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { getConsultation, getConsultationAddenda, getDoctorNursingIntake, type DoctorOpdQueueItem, type NursingIntake } from "../api/doctorOpd";
import type { Prescription } from "../api/clinicalOrders";
import { verifyPrintableConsultation, verifiedNursingHandoff } from "../api/demoReadiness";

import "./ClinicalPrints.css";

type DoctorIdentity = {
  doctorId?: number | null;
  doctorFullName?: string | null;
  doctorMedicalRegistrationNumber?: string | null;
};

const printClock = new Intl.DateTimeFormat("en-IN", {
  year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});
function formatPrintTime(value: string) {
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
  const d = new Date(local.test(value) ? value + "+05:30" : value);
  return Number.isFinite(d.getTime()) ? printClock.format(d) + " IST" : "Time unavailable";
}

const hasRecordedValue = (value?: string | number | null) =>
  value != null && (typeof value !== "string" || Boolean(value.trim()));
const recorded = (value?: string | number | null) =>
  hasRecordedValue(value) ? String(value) : "Not recorded";

type RecordField = readonly [label: string, value: string | number | null | undefined];

// Print every recorded value. Missing fields are named, not silently omitted
// or inferred to be normal. Long notes wrap and may continue on another page.
function PrintedFields({ fields }: { fields: readonly RecordField[] }) {
  const present = fields.filter(([, value]) => hasRecordedValue(value));
  const missing = fields.filter(([, value]) => !hasRecordedValue(value)).map(([label]) => label);
  return <>
    {present.length > 0 && <dl className="gbk-print-clinical-notes">
      {present.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{recorded(value)}</dd></div>)}
    </dl>}
    {missing.length > 0 && <p className="gbk-print-missing"><strong>Not recorded:</strong> {missing.join("; ")}.</p>}
  </>;
}

function PrintHeader({ title, patientName, patientId, visitId, doctor, signedAt, patientDetails, children }: {
  title: string; patientName: string; patientId: number; visitId: number;
  doctor: DoctorIdentity; signedAt: string | null; patientDetails?: string; children?: ReactNode;
}) {
  return <>
    <header className="gbk-clinical-print-header">
      <div className="gbk-print-brand-row">
        <p className="gbk-print-brand">GBK <span>HealthCare</span></p>
        <span className="gbk-print-signed">SIGNED RECORD</span>
      </div>
      <div className="gbk-print-title-row">
        <h1>{title}</h1>
        <div className="gbk-print-date"><span>Signed on</span><strong>{signedAt ? formatPrintTime(signedAt) : "Time unavailable"}</strong></div>
      </div>
    </header>
    <dl className="gbk-print-identities">
      <div className="gbk-print-patient"><dt>Patient</dt><dd>{patientName}{patientDetails && <small>{patientDetails}</small>}</dd></div>
      <div><dt>Patient ID / Visit ID</dt><dd>#{patientId} / #{visitId}</dd></div>
      <div><dt>Doctor (current profile)</dt><dd>{recorded(doctor.doctorFullName)}{doctor.doctorId != null && <> · #{doctor.doctorId}</>}</dd></div>
      <div><dt>Medical registration (current profile)</dt><dd>{recorded(doctor.doctorMedicalRegistrationNumber)}</dd></div>
      {children}
    </dl>
  </>;
}

export function PrintablePrescription({ prescription, label, patientName, patientId }: {
  prescription: Prescription; label: string; patientName: string; patientId: number;
}) {
  return <section className="rx-print-document gbk-clinical-print gbk-print-prescription" aria-label="Printable signed prescription">
    <PrintHeader title="Prescription" patientName={patientName} patientId={patientId}
      visitId={prescription.patientVisitId} doctor={prescription} signedAt={prescription.signedAt}>
      <div><dt>Prescription</dt><dd>#{prescription.id} · Version {prescription.revision}</dd></div>
      <div><dt>Version status</dt><dd>{label}</dd></div>
    </PrintHeader>
    {label !== "CURRENT SIGNED" && <p className="gbk-print-warning">Historical or unverified signed version — not for dispensing as the current prescription.</p>}
    <h2 className="gbk-print-section-heading">Medicines</h2>
    <table className="gbk-print-table">
      <thead><tr><th>Medicine / route</th><th>Dose</th><th>Frequency</th><th>Duration</th><th>Qty</th></tr></thead>
      <tbody>{prescription.items.map((m, i) => <tr key={m.id ?? i}>
        <td><strong>{m.medicineName}</strong><small>{recorded(m.route)}</small>
          <small>Start: {recorded(m.startDate)}</small>
          {m.instructions && <small className="gbk-print-instructions">Instructions: {m.instructions}</small>}
        </td>
        <td>{recorded(m.dosage)}</td><td>{recorded(m.frequency)}</td><td>{recorded(m.duration)}</td><td>{recorded(m.quantity)}</td>
      </tr>)}</tbody>
    </table>
    {prescription.notes && <section className="gbk-print-notes"><h2 className="gbk-print-section-heading">Prescription notes</h2><p>{prescription.notes}</p></section>}
    <footer className="gbk-print-footer">Printed from the signed prescription record. Doctor profile information reflects the current profile, not a snapshot at the time of signing.</footer>
  </section>;
}

function PrintedNursingHandoff({ handoff }: { handoff: NursingIntake | null }) {
  if (!handoff) return <section className="gbk-print-section"><h2 className="gbk-print-section-heading">Nursing observations</h2><p>Signed nursing handoff unavailable or not verified. No nursing measurements included.</p></section>;
  const i = handoff.intake;
  const measure = (value: number | null, unit: string) => typeof value === "number" && Number.isFinite(value) ? `${value} ${unit}` : "Not recorded";
  const bp = i.bpSystolic == null && i.bpDiastolic == null ? "Not recorded" : `${i.bpSystolic ?? "—"}/${i.bpDiastolic ?? "—"} mmHg`;
  const temperature = typeof i.temperatureC === "number" && Number.isFinite(i.temperatureC)
    ? `${i.temperatureC} °C (${(i.temperatureC * 9 / 5 + 32).toFixed(1)} °F)` : "Not recorded";
  const values = [
    ["Blood pressure", bp], ["Pulse", measure(i.pulseRate, "bpm")], ["Temperature", temperature],
    ["Oxygen saturation", measure(i.oxygenSaturation, "%")], ["Respiratory rate", measure(i.respiratoryRate, "breaths/min")],
    ["Height", measure(i.heightCm, "cm")], ["Weight", measure(i.weightKg, "kg")], ["BMI", measure(i.bmi, "kg/m²")],
  ] as const;
  return <section className="gbk-print-section">
    <h2 className="gbk-print-section-heading">Nursing observations</h2>
    <p className="gbk-print-handoff">Signed handoff: {i.signedAt ? formatPrintTime(i.signedAt) : "Time unavailable"} · {recorded(handoff.nurseName)} (staff #{handoff.nurseStaffId})</p>
    {i.sharedVitalsOrigin && <p className="gbk-print-scope"><strong>Shared nursing vitals</strong> · Original visit #{i.sharedVitalsOrigin.visitId} · Original intake signed {formatPrintTime(i.sharedVitalsOrigin.signedAt)} · Staff #{i.sharedVitalsOrigin.nurseStaffId}. Not newly measured at this handoff.</p>}
    <dl className="gbk-print-vitals">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <dl className="gbk-print-clinical-notes gbk-print-allergies">
      <div><dt>Allergies</dt><dd>{recorded(i.allergies)}</dd></div>
    </dl>
    <PrintedFields fields={[["Medication reconciliation", i.medicationReconciliation], ["Nursing notes", i.nursingNotes]]}/>
  </section>;
}

// Mount for one specific encounter; print only after the server re-verifies the saved record.
export function SignedConsultationPrint({ encounter, disabled }: {
  encounter: DoctorOpdQueueItem; disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<(ReturnType<typeof verifyPrintableConsultation> & { nursing: NursingIntake | null }) | null>(null);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  async function print() {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const [consultation, addenda, nursing] = await Promise.all([
        getConsultation(encounter.queueEntryId), getConsultationAddenda(encounter.queueEntryId),
        getDoctorNursingIntake(encounter.queueEntryId).catch(() => null),
      ]);
      const verified = verifyPrintableConsultation(encounter.queueEntryId, encounter.patientVisitId, consultation, addenda);
      if (!mounted.current) return;
      flushSync(() => setSnapshot({ ...verified, nursing: verifiedNursingHandoff(encounter.patientVisitId, nursing) }));
      window.print();
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Could not print the signed clinical record.");
    } finally {
      inFlight.current = false;
      if (mounted.current) { setSnapshot(null); setBusy(false); }
    }
  }
  const c = snapshot?.consultation;
  const notes: readonly RecordField[] = c ? [
    ["Patient-reported complaint", c.patientReportedComplaints], ["Chief complaints", c.chiefComplaints],
    ["History of present illness", c.presentIllness], ["General examination", c.generalExamination],
    ["Heart examination", c.heartExamination], ["Lung examination", c.lungsExamination],
    ["Abdominal examination", c.abdomenExamination], ["Rectal examination", c.rectalExamination],
    ["Assessment", c.assessment], ["Doctor notes", c.doctorNotes],
  ] : [];
  return <>
    <button type="button" className="button-secondary" disabled={disabled || busy} onClick={() => void print()}>
      {busy ? "Preparing print…" : "Print signed consultation"}
    </button>
    {error && <p role="alert" className="doctor-opd-error">{error}</p>}
    {c && snapshot && createPortal(
      <section className="rx-print-document gbk-clinical-print gbk-print-consultation" aria-label="Printable signed consultation">
        <PrintHeader title="Consultation record" patientName={encounter.patientName} patientId={encounter.patientId}
          visitId={c.patientVisitId} doctor={c} signedAt={c.signedAt}
          patientDetails={[encounter.patientAge != null ? `${encounter.patientAge} years` : "", encounter.patientGender].filter(Boolean).join(" · ")}/>
        <PrintedNursingHandoff handoff={snapshot.nursing} />
        <section className="gbk-print-section">
          <h2 className="gbk-print-section-heading">Clinical record</h2>
          <dl className="gbk-print-clinical-notes gbk-print-priority">
            <div><dt>Diagnosis</dt><dd>{recorded(c.diagnosis)}</dd></div>
            <div><dt>Treatment plan</dt><dd>{recorded(c.treatmentPlan)}</dd></div>
          </dl>
          <PrintedFields fields={notes}/>
        </section>
        <section className="gbk-print-section gbk-print-addenda">
          <h2 className="gbk-print-section-heading">Signed-record addenda</h2>
          {snapshot.addenda.length ? snapshot.addenda.map(a => <section className="gbk-print-notes" key={a.id}>
            <strong>{formatPrintTime(a.createdAt)} · Doctor #{a.doctorId}</strong><p>{a.text}</p>
          </section>) : <p>No addenda recorded.</p>}
        </section>
        <footer className="gbk-print-footer">
          <strong>Not a prescription.</strong> Prescriptions, tests, billing and follow-up are separate records. Doctor profile information reflects the current profile, not a snapshot at signing.
        </footer>
      </section>, document.body)}
  </>;
}
