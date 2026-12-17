import type { Prescription, PrescriptionItem } from "../api/clinicalOrders";
import { formatClinicCheckIn } from "./staff/queueTime";

export function RecordedValue({ value }: { value: string | number | null | undefined }) {
  return value == null || value === "" ? "Not recorded" : value;
}

export function MedicineDetails({ item }: { item: PrescriptionItem }) {
  const fields = [
    ["Dosage", item.dosage], ["Frequency", item.frequency], ["Duration", item.duration],
    ["Route", item.route], ["Quantity", item.quantity], ["Start date", item.startDate],
  ] as const;

  return <div className="medicine-details">
    <dl>
      {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><RecordedValue value={value} /></dd></div>)}
      <div className="medicine-instructions"><dt>Administration instructions</dt><dd><RecordedValue value={item.instructions} /></dd></div>
    </dl>
  </div>;
}

export default function PrescriptionDetails({ prescription, versionLabel }: { prescription: Prescription; versionLabel?: string }) {
  return <div className="prescription-details">
    <header>
      <strong>Prescription v{prescription.revision}</strong>
      <span className={`clinical-order-badge ${versionLabel && prescription.status === "SIGNED" && versionLabel !== "CURRENT SIGNED" ? "historical" : prescription.status.toLowerCase()}`}>{versionLabel ?? prescription.status}</span>
    </header>
    {prescription.signedAt && <p>Signed {formatClinicCheckIn(prescription.signedAt)}</p>}
    {prescription.notes && <p className="prescription-notes"><strong>Prescription notes</strong> {prescription.notes}</p>}
    <ol className="prescription-medicines">
      {prescription.items.map((item, index) => <li key={item.id ?? index}>
        <strong>{item.medicineName}</strong>
        <MedicineDetails item={item} />
      </li>)}
    </ol>
  </div>;
}
