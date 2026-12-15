import { clinicCalendarDate } from "./common/clinicCalendarDate";
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useAppDialogs } from "./common/AppDialogContext";
import MedicineDrawer from "./MedicineDrawer";
import PrescriptionDetails, { MedicineDetails } from "./PrescriptionDetails";
import type { FormEvent } from "react";
import {
  createInvestigation,
  createPrescription,
  createReferral,
  listInvestigations,
  listPrescriptions,
  listReferrals,
  setInvestigationStatus,
  setReferralStatus,
  signPrescription,
  updatePrescription,
  type Investigation,
  type Prescription,
  type PrescriptionItem,
  type Referral,
} from "../api/clinicalOrders";
import "./ClinicalOrdersPanel.css";

const emptyItem = (): PrescriptionItem => ({
  medicineName: "",
  dosage: "",
  route: "",
  frequency: "",
  duration: "",
  quantity: 1,
  instructions: "",
  startDate: clinicCalendarDate(),
});
function editableItem(item: PrescriptionItem): PrescriptionItem {
  const copy = { ...item };
  delete copy.id;
  return copy;
}
export type OrderDraftBlocker = "saving" | "medicine-editor" | "prescription" | "investigation" | "referral";
type Props = {
  queueEntryId: number;
  encounterStatus: string;
  checkoutStatus: string | null | undefined;
  patientName: string;
  patientId: number;
  onDraftActivity: (blocker: OrderDraftBlocker | null) => void;
};
function ClinicalOrdersPanel({ queueEntryId, encounterStatus, checkoutStatus, patientName, patientId, onDraftActivity }: Props) {
  const dialogs = useAppDialogs();
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [items, setItems] = useState<PrescriptionItem[]>([]);
  const [medicineEditor, setMedicineEditor] = useState<{ index: number | null; item: PrescriptionItem } | null>(null);
  const [expandedItem, setExpandedItem] = useState<number | null>(null);
  const [printing, setPrinting] = useState<Prescription | null>(null);
  const operation = useRef(false);
  const discardPromptPending = useRef(false);
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [supersedes, setSupersedes] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [prescriptionDirty, setPrescriptionDirty] = useState(false);
  const [investigationDirty, setInvestigationDirty] = useState(false);
  const [referralDirty, setReferralDirty] = useState(false);
  const blocker: OrderDraftBlocker | null = busy ? "saving" : medicineEditor ? "medicine-editor" : prescriptionDirty ? "prescription" : investigationDirty ? "investigation" : referralDirty ? "referral" : null;
  useEffect(() => {
    onDraftActivity(blocker);
    return () => onDraftActivity(null);
  }, [blocker, onDraftActivity]);
  useEffect(() => {
    const clearPrint = () => setPrinting(null);
    window.addEventListener("afterprint", clearPrint);
    return () => window.removeEventListener("afterprint", clearPrint);
  }, []);

  function printPrescription(prescription: Prescription) {
    flushSync(() => setPrinting(prescription));
    window.print();
  }

  function applyMedicine(item: PrescriptionItem) {
    if (!medicineEditor) return;
    const { index } = medicineEditor;
    setItems((current) => index === null ? [...current, item] : current.map((row, position) => position === index ? item : row));
    setExpandedItem(null);
    setPrescriptionDirty(true);
    setMedicineEditor(null);
  }
  const canOrder = [
    "IN_CONSULTATION",
    "ON_HOLD",
    "CONSULTATION_SIGNED",
  ].includes(encounterStatus);
  async function reload() {
    const [p, i, r] = await Promise.all([
      listPrescriptions(queueEntryId),
      listInvestigations(queueEntryId),
      listReferrals(queueEntryId),
    ]);
    setPrescriptions(p);
    setInvestigations(i);
    setReferrals(r);
  }
  useEffect(() => {
    let alive = true;
    Promise.all([
      listPrescriptions(queueEntryId),
      listInvestigations(queueEntryId),
      listReferrals(queueEntryId),
    ])
      .then(([p, i, r]) => {
        if (alive) {
          setPrescriptions(p);
          setInvestigations(i);
          setReferrals(r);
        }
      })
      .catch((e) => {
        if (alive)
          setError(
            e instanceof Error ? e.message : "Could not load clinical orders.",
          );
      });
    return () => {
      alive = false;
    };
  }, [queueEntryId]);
  async function run(
    task: () => Promise<unknown>,
    success: string,
  ): Promise<boolean> {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
      setMessage(success);
      await reload().catch(() => setError("The order was saved, but the order list could not refresh."));
      return true;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Clinical order update failed.",
      );
      return false;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function approveDiscardingDraft(): Promise<boolean> {
    if (!prescriptionDirty) return true;
    if (discardPromptPending.current) return false;
    discardPromptPending.current = true;
    try {
      return await dialogs.confirm({
        title: "Discard unsaved prescription changes?",
        description: "The current prescription draft has unsaved changes.",
        variant: "warning",
        confirmLabel: "Discard changes",
        cancelLabel: "Keep editing",
      });
    } finally {
      discardPromptPending.current = false;
    }
  }
  async function startEdit(p?: Prescription) {
    if (!await approveDiscardingDraft()) return;
    setMessage("");
    setPrescriptionDirty(false);
    setEditing(p?.status === "DRAFT" ? p.id : null);
    setSupersedes(null);
    setNotes(p?.notes || "");
    setItems(p?.items.map(editableItem) ?? []);
    setExpandedItem(null);
  }
  async function replace(p: Prescription) {
    if (!await approveDiscardingDraft()) return;
    setMessage("");
    setPrescriptionDirty(true);
    setEditing(null);
    setSupersedes(p.id);
    setNotes(p.notes || "");
    setItems(p.items.map(editableItem));
    setExpandedItem(null);
  }
  async function savePrescription(e: FormEvent) {
    e.preventDefault();
    if (!canOrder || !items.length || items.length > 30) return;
    const payload = { notes, items };
    await run(async () => {
      if (editing) await updatePrescription(queueEntryId, editing, payload);
      else
        await createPrescription(queueEntryId, {
          ...payload,
          supersedesPrescriptionId: supersedes,
        });
      setEditing(null);
      setSupersedes(null);
      setItems([]);
      setExpandedItem(null);
      setNotes("");
      setPrescriptionDirty(false);
    }, "Medicines saved. Review & complete will let you confirm the prescription and consultation together.");
  }
  async function saveInvestigation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (
      await run(
        () =>
          createInvestigation(queueEntryId, {
            type: f.get("type") as Investigation["type"],
            name: String(f.get("name")),
            indication: String(f.get("indication")),
            priority: f.get("priority") as Investigation["priority"],
          }),
        "Investigation order created.",
      )
    ) {
      form.reset();
      setInvestigationDirty(false);
    }
  }
  async function saveReferral(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (
      await run(
        () =>
          createReferral(queueEntryId, {
            specialty: String(f.get("specialty")),
            providerOrFacility: String(f.get("providerOrFacility")),
            clinicalReason: String(f.get("clinicalReason")),
            priority: f.get("priority") as Referral["priority"],
            instructions: String(f.get("instructions")),
          }),
        "Referral created.",
      )
    ) {
      form.reset();
      setReferralDirty(false);
    }
  }
  return (
    <section
      className="clinical-orders"
      aria-label="Prescription, investigation and referral orders"
    >
      <header className="clinical-orders-heading">
        <div>
          <h4>Treatment</h4>
          <p>
            Add medicines or tests only when needed.
          </p>
        </div>
        <span className="clinical-orders-state">
          Checkout:{" "}
          {encounterStatus !== "CONSULTATION_SIGNED" ? "Pending consultation" :
            checkoutStatus === "PENDING" ? "Pending" :
            checkoutStatus === "COMPLETE" ? "Complete" : "Consultation signed"}
        </span>
      </header>
      {(prescriptionDirty || investigationDirty || referralDirty) && <p className="treatment-unsaved" role="status">Unsaved treatment changes. Save or clear them before signing the consultation.</p>}
      {error && (
        <p className="clinical-orders-alert" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="clinical-orders-success" role="status">
          {message}
        </p>
      )}
      <div id="doctor-treatment-prescriptions" className="clinical-orders-content prescription-workspace treatment-medicines">
        <form id="doctor-prescription-draft" className="clinical-order-form prescription-draft" onSubmit={(event) => void savePrescription(event)}>
          <header className="prescription-draft-heading">
            <div>
              <h5 tabIndex={-1}>{supersedes ? `Replacement for prescription #${supersedes}` : editing ? "Edit prescription draft" : "Medicines"}</h5>
              <small>{items.length} {items.length === 1 ? "medicine" : "medicines"}</small>
            </div>
            <button type="button" className="button-primary" disabled={busy || !canOrder || items.length >= 30}
              onClick={() => { setMessage(""); setMedicineEditor({ index: null, item: emptyItem() }); }}>+ Add medicine</button>
          </header>
          {items.length === 0 ? <p className="prescription-empty">No medicines added to the current draft.</p> :
            <table className="prescription-table" aria-label="Draft medicines">
              <thead><tr><th scope="col">Medicine</th><th scope="col">Dosage</th><th scope="col">Frequency</th>
                <th scope="col">Duration</th><th scope="col">Actions</th></tr></thead>
              {items.map((item, index) => <tbody key={index}>
                <tr>
                  <th scope="row">{item.medicineName}</th>
                  <td data-label="Dosage">{item.dosage}</td><td data-label="Frequency">{item.frequency}</td>
                  <td data-label="Duration">{item.duration}</td>
                  <td className="prescription-row-actions">
                    <button type="button" aria-label={`Details for ${item.medicineName}`}
                      aria-expanded={expandedItem === index} onClick={() => setExpandedItem(expandedItem === index ? null : index)}>Details</button>
                    <button type="button" aria-label={`Edit ${item.medicineName}`} disabled={busy || !canOrder}
                      onClick={() => setMedicineEditor({ index, item })}>Edit</button>
                    <button type="button" aria-label={`Remove ${item.medicineName}`} disabled={busy || !canOrder} onClick={() => {
                      setItems((current) => current.filter((_, position) => position !== index));
                      setExpandedItem(null);
                      setPrescriptionDirty(true);
                    }}>Remove</button>
                  </td>
                </tr>
                {expandedItem === index && <tr className="prescription-expanded-row"><td colSpan={5}><MedicineDetails item={item} /></td></tr>}
              </tbody>)}
            </table>}
          <details className="treatment-optional"><summary>Prescription notes (optional){notes.trim() ? " · Contains notes" : ""}</summary><label>Notes
            <textarea rows={2} maxLength={5000} value={notes} disabled={busy || !canOrder}
              onChange={(event) => { setNotes(event.target.value); setPrescriptionDirty(true); }} />
          </label></details>
          <div className="clinical-order-actions">
            {(items.length > 0 || prescriptionDirty) && <button type="submit" className="button-primary" disabled={busy || !canOrder || !items.length || Boolean(medicineEditor)}>{busy ? "Saving…" : "Save medicines as draft"}</button>}
            {prescriptionDirty && <small role="status">{items.length ? "Save these medicines before selecting Review & complete." : "No medicines to save. Clear the editor to discard the unsaved changes."}</small>}
            {(editing || supersedes || prescriptionDirty) && <button type="button" onClick={() => startEdit()} disabled={busy}>Clear editor</button>}
          </div>
        </form>
        <div className="clinical-order-history" hidden={prescriptions.length === 0}>
          <h5>Saved prescriptions for this visit</h5>
          {prescriptions.length === 0 ? <p>No prescriptions have been created for this encounter.</p> :
            prescriptions.map((prescription) => <article className="clinical-order-record" key={prescription.id}>
              <details>
                <summary>
                  <strong>Prescription v{prescription.revision}</strong>
                  <span className={`clinical-order-badge ${prescription.status.toLowerCase()}`}>{prescription.status}</span>
                  <span>{prescription.items.length} {prescription.items.length === 1 ? "medicine" : "medicines"}</span>
                </summary>
                <PrescriptionDetails prescription={prescription} />
              </details>
              <div className="clinical-order-actions">
                {prescription.status === "DRAFT" ? <>
                  <button type="button" disabled={busy || !canOrder} onClick={() => startEdit(prescription)}>Edit draft</button>
                  <button type="button" disabled={busy || !canOrder}
                    onClick={() => void run(() => signPrescription(queueEntryId, prescription.id), "Prescription signed.")}>Sign prescription</button>
                </> : <>
                  <button type="button" onClick={() => printPrescription(prescription)}>Print</button>
                  <button type="button" disabled={busy || !canOrder} onClick={() => replace(prescription)}>Create replacement</button>
                </>}
              </div>
            </article>)}
        </div>
      </div>
      {medicineEditor && <MedicineDrawer item={medicineEditor.item} editing={medicineEditor.index !== null}
        onApply={applyMedicine} onDismiss={() => setMedicineEditor(null)} />}
      {printing && createPortal(
        <section className="rx-print-document" aria-label="Printable signed prescription">
          <h1>GBK HealthCare</h1>
          <h2>Signed prescription</h2>
          <p>{patientName} &middot; Patient #{patientId} &middot; Visit #{printing.patientVisitId} &middot; Doctor #{printing.doctorId}</p>
          <PrescriptionDetails prescription={printing} />
        </section>, document.body)}
      <details id="doctor-treatment-investigations" className="treatment-optional treatment-section">
          <summary><span><strong>Lab &amp; diagnostic tests</strong><small>Optional · {investigations.length} recorded{investigationDirty ? " · Unsaved changes" : ""}</small></span><span className="treatment-add-label">+ Add test</span></summary>
          <div className="clinical-orders-content treatment-expanded">
          <form
            className="clinical-order-form"
            onChange={() => setInvestigationDirty(true)}
            onSubmit={(e) => void saveInvestigation(e)}
          >
            <h5>Order a test</h5>
            <div className="clinical-order-grid">
              <label>
                Type
                <select name="type">
                  <option value="LAB">Laboratory</option>
                  <option value="IMAGING">Diagnostic imaging</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label>
                Priority
                <select name="priority">
                  <option>ROUTINE</option>
                  <option>URGENT</option>
                  <option>STAT</option>
                </select>
              </label>
              <label className="wide">
                Test name
                <input name="name" required maxLength={180} />
              </label>
              <label className="wide">
                Clinical indication
                <textarea name="indication" maxLength={10000} rows={2} />
              </label>
            </div>
            <div className="clinical-order-actions"><button type="submit" disabled={busy || !canOrder}>Add test</button><button type="reset" disabled={busy} onClick={() => setInvestigationDirty(false)}>Clear</button></div>
          </form>
          <div className="clinical-order-history">
            <h5>Investigation orders</h5>
            {investigations.map((o) => (
              <article className="clinical-order-record" key={o.id}>
                <header>
                  <strong>{o.name}</strong>
                  <span className="clinical-order-badge">{o.status}</span>
                </header>
                <p>
                  {o.type} · {o.priority} ·{" "}
                  {new Date(o.orderedAt).toLocaleString()}
                </p>
                {o.indication && <small>{o.indication}</small>}
                <small>Order status only; no result is recorded.</small>
                {o.status === "ORDERED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          setInvestigationStatus(
                            queueEntryId,
                            o.id,
                            "IN_PROGRESS",
                          ),
                        "Investigation marked in progress.",
                      )
                    }
                  >
                    Start
                  </button>
                )}
                {o.status === "IN_PROGRESS" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          setInvestigationStatus(
                            queueEntryId,
                            o.id,
                            "COMPLETED",
                          ),
                        "Investigation marked complete.",
                      )
                    }
                  >
                    Mark complete
                  </button>
                )}
              </article>
            ))}
          </div>
        </div></details>
      <details id="doctor-treatment-referrals" className="treatment-optional treatment-section">
        <summary><span><strong>Additional actions · Referrals</strong><small>Optional · {referrals.length} recorded{referralDirty ? " · Unsaved changes" : ""}</small></span><span className="treatment-add-label">+ Refer</span></summary>
        <div className="clinical-orders-content treatment-expanded">
          <form
            className="clinical-order-form"
            onChange={() => setReferralDirty(true)}
            onSubmit={(e) => void saveReferral(e)}
          >
            <h5>New referral</h5>
            <div className="clinical-order-grid">
              <label>
                Specialty
                <input name="specialty" required maxLength={160} />
              </label>
              <label>
                Priority
                <select name="priority">
                  <option>ROUTINE</option>
                  <option>URGENT</option>
                  <option>STAT</option>
                </select>
              </label>
              <label className="wide">
                Provider or facility
                <input name="providerOrFacility" maxLength={200} />
              </label>
              <label className="wide">
                Clinical reason
                <textarea
                  name="clinicalReason"
                  required
                  maxLength={10000}
                  rows={3}
                />
              </label>
              <label className="wide">
                Instructions
                <textarea name="instructions" maxLength={10000} rows={2} />
              </label>
            </div>
            <div className="clinical-order-actions"><button type="submit" disabled={busy || !canOrder}>Create referral</button><button type="reset" disabled={busy} onClick={() => setReferralDirty(false)}>Clear</button></div>
          </form>
          <div className="clinical-order-history">
            <h5>Referrals</h5>
            {referrals.map((r) => (
              <article className="clinical-order-record" key={r.id}>
                <header>
                  <strong>{r.specialty}</strong>
                  <span className="clinical-order-badge">{r.status}</span>
                </header>
                <p>
                  {r.priority} ·{" "}
                  {r.providerOrFacility || "Provider not specified"}
                </p>
                <small>{r.clinicalReason}</small>
                {r.instructions && <small>{r.instructions}</small>}
                {r.status === "CREATED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => setReferralStatus(queueEntryId, r.id, "SENT"),
                        "Referral marked sent.",
                      )
                    }
                  >
                    Mark sent
                  </button>
                )}
              </article>
            ))}
          </div>
        </div></details>
    </section>
  );
}
export default ClinicalOrdersPanel;
