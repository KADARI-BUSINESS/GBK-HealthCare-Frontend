import { clinicCalendarDate } from "./common/clinicCalendarDate";
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useAppDialogs } from "./common/AppDialogContext";
import MedicineDrawer from "./MedicineDrawer";
import PrescriptionDetails, { RecordedValue } from "./PrescriptionDetails";
import type { FormEvent } from "react";
import {
  createInvestigation,
  createPrescription,
  createReferral,
  discardSavedPrescription,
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
import { resolvePrescriptionVersions, prescriptionVersionLabel, canSignDraft } from "../api/prescriptionVersions";
import { prescriptionWorkspaceActions, draftMatches, changeMedicine } from "../api/prescriptionWorkspace";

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
function MedicineTable({ items, onEdit, onDelete, disabled = false }: { items: PrescriptionItem[]; disabled?: boolean; onEdit?: (index: number) => void; onDelete?: (index: number) => void }) {
  return <div className="rx-compact-table-wrap"><table className="rx-compact-table" aria-label="Prescription medicines">
    <thead><tr><th scope="col">Medicine</th><th scope="col">Dose</th><th scope="col">Frequency</th><th scope="col">Duration</th><th scope="col">Qty</th>{onEdit && <th scope="col">Actions</th>}</tr></thead>
    <tbody>{items.map((item, index) => <tr key={item.id ?? index}>
      <td><strong><RecordedValue value={item.medicineName} /></strong><small><RecordedValue value={item.route} /></small>
        <details className="rx-compact-details"><summary>Details</summary><small>Start: <RecordedValue value={item.startDate} /></small><small>Instructions: <RecordedValue value={item.instructions} /></small></details>
      </td>
      <td><RecordedValue value={item.dosage} /></td><td><RecordedValue value={item.frequency} /></td>
      <td><RecordedValue value={item.duration} /></td><td><RecordedValue value={item.quantity} /></td>
      {onEdit && <td><div className="rx-row-icons">
        <button type="button" aria-label={"Edit " + item.medicineName} title="Edit medicine" disabled={disabled} onClick={() => onEdit(index)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 4 4 4M4 20l4-1 12-12-4-4L4 15z"/></svg>
        </button>
        <button type="button" className="rx-delete-icon" aria-label={"Delete " + item.medicineName} title="Delete medicine" disabled={disabled} onClick={() => onDelete?.(index)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>
        </button>
      </div></td>}
    </tr>)}</tbody>
  </table></div>;
}
export type OrderDraftBlocker = "saving" | "medicine-editor" | "prescription" | "investigation" | "referral";
type Props = {
  queueEntryId: number;
  activeSection: "prescriptions" | "tests";
  encounterStatus: string;
  checkoutStatus: string | null | undefined;
  patientName: string;
  patientId: number;
  onDraftActivity: (blocker: OrderDraftBlocker | null) => void;
};
function ClinicalOrdersPanel({ queueEntryId, activeSection, encounterStatus, checkoutStatus, patientName, patientId, onDraftActivity }: Props) {
  const dialogs = useAppDialogs();
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [medicineEditor, setMedicineEditor] = useState<{ index: number | null; item: PrescriptionItem; base: Prescription | undefined } | null>(null);
  const [printing, setPrinting] = useState<{ prescription: Prescription; label: string } | null>(null);
  const operation = useRef(false);
  const discardPromptPending = useRef(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [investigationDirty, setInvestigationDirty] = useState(false);
  const [investigationEditorOpen, setInvestigationEditorOpen] = useState(false);
  const [referralEditorOpen, setReferralEditorOpen] = useState(false);
  const [referralDirty, setReferralDirty] = useState(false);
  const blocker: OrderDraftBlocker | null = busy ? "saving" : medicineEditor ? "medicine-editor" : investigationDirty || investigationEditorOpen ? "investigation" : referralDirty || referralEditorOpen ? "referral" : null;
  useEffect(() => {
    onDraftActivity(blocker);
    return () => onDraftActivity(null);
  }, [blocker, onDraftActivity]);
  useEffect(() => {
    const clearPrint = () => setPrinting(null);
    window.addEventListener("afterprint", clearPrint);
    return () => window.removeEventListener("afterprint", clearPrint);
  }, []);

  async function printPrescription(prescription: Prescription) {
    if (prescription.status !== "SIGNED" || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      const fresh = await listPrescriptions(queueEntryId);
      const verified = fresh.find(p => p.id === prescription.id && p.patientVisitId === prescription.patientVisitId && p.status === "SIGNED");
      if (!verified) throw new Error("Signed prescription could not be verified.");
      const label = prescriptionVersionLabel(verified, fresh);
      flushSync(() => setPrinting({ prescription: verified, label }));
      window.print();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify prescription before printing.");
    } finally {
      setPrinting(null);
      operation.current = false;
      setBusy(false);
    }
  }

  const canOrder = ["IN_CONSULTATION", "ON_HOLD", "CONSULTATION_SIGNED"].includes(encounterStatus);
  const savedDrafts = prescriptions.filter(p => p.status === "DRAFT");
  const activeDraft = savedDrafts.length === 1 ? savedDrafts[0] : undefined;
  const { current: latestSigned, ambiguous: ambiguousHistory } = resolvePrescriptionVersions(prescriptions);
  const invalidDraft = Boolean(activeDraft && !canSignDraft(activeDraft, prescriptions));
  const editableDraft = activeDraft && !invalidDraft ? activeDraft : undefined;
  const historicalPrescriptions = prescriptions.filter(p => p.status !== "DRAFT" && p.id !== latestSigned?.id);
  const consultationSigned = encounterStatus === "CONSULTATION_SIGNED";
  const checkoutLabel = checkoutStatus === "PENDING" ? "Checkout pending" : checkoutStatus === "COMPLETE" ? "Checkout complete" : "Consultation signed";
  const actions = prescriptionWorkspaceActions({
    loaded: ordersLoaded, canOrder, ambiguous: ambiguousHistory,
    hasCurrent: Boolean(latestSigned), draftCount: savedDrafts.length,
    validDraft: Boolean(editableDraft), drawerOpen: Boolean(medicineEditor),
    busy, itemCount: editableDraft?.items.length ?? 0, consultationSigned,
  });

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
          setOrdersLoaded(true);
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
    prescriptionWrite = false,
  ): Promise<boolean> {
    if (operation.current || !ordersLoaded) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
      setMessage(success);
      await (prescriptionWrite ? listPrescriptions(queueEntryId).then(setPrescriptions) : reload()).catch(() => { setOrdersLoaded(false); setError("The order was saved, but the order list could not refresh. Reopen this visit before continuing."); });
      return true;
    } catch (e) {
      if (prescriptionWrite) setOrdersLoaded(false);
      setError((e instanceof Error ? e.message : "Clinical order update failed.")
        + (prescriptionWrite ? " Reopen this visit to verify the latest prescription before trying again." : ""));
      return false;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  function openMedicine(index: number | null) {
    if (operation.current || discardPromptPending.current || !actions.canEdit) return;
    if (index === null && !actions.canAdd) return;
    const item = index === null ? emptyItem() : editableDraft?.items[index];
    if (!item) return;
    setError(""); setMessage("");
    setMedicineEditor({ index, item: editableItem(item), base: editableDraft });
  }

  async function saveDraft(nextItems: PrescriptionItem[], notes: string, base?: Prescription, replaces?: Prescription) {
    if (!canOrder || !ordersLoaded || ambiguousHistory || operation.current || nextItems.length < 1 || nextItems.length > 30) return false;
    if (base ? !editableDraft || !draftMatches(base, editableDraft)
      : savedDrafts.length > 0 || (replaces ? latestSigned?.id !== replaces.id : Boolean(latestSigned))) {
      setError("The prescription changed. Close and reopen the visit before continuing.");
      setOrdersLoaded(false);
      return false;
    }
    const payload = { notes, items: nextItems.map(editableItem) };
    return run(async () => {
      const saved = base
        ? await updatePrescription(queueEntryId, base.id, { ...payload, expectedToken: base.discardToken! })
        : await createPrescription(queueEntryId, { ...payload, supersedesPrescriptionId: replaces?.id ?? null });
      if (saved.status !== "DRAFT" || !saved.id || !saved.discardToken ||
        saved.items.length !== payload.items.length ||
        (base && (saved.id !== base.id || saved.patientVisitId !== base.patientVisitId || saved.doctorId !== base.doctorId || saved.revision !== base.revision)) ||
        (replaces && (saved.patientVisitId !== replaces.patientVisitId || saved.doctorId !== replaces.doctorId)) ||
        saved.supersedesPrescriptionId !== (base?.supersedesPrescriptionId ?? replaces?.id ?? null)) {
        throw new Error("The saved prescription could not be verified.");
      }
      setPrescriptions(current => [saved, ...current.filter(record => record.id !== saved.id)].sort((a, b) => b.revision - a.revision));
    }, "", true);
  }

  async function applyMedicine(item: PrescriptionItem) {
    if (!medicineEditor || operation.current || !ordersLoaded || !canOrder) return;
    const { index, base } = medicineEditor;
    const next = changeMedicine(base?.items ?? [], index, item);
    if (!next) { setError("Medicine entry is no longer valid. Reopen the prescription."); return; }
    if (await saveDraft(next, base?.notes ?? "", base)) setMedicineEditor(null);
  }

  async function replace(p: Prescription) {
    if (!actions.showUpdate || operation.current || discardPromptPending.current) return;
    await saveDraft(p.items, p.notes ?? "", undefined, p);
  }

  async function discardPersistedDraft(p: Prescription, lastMedicine?: string) {
    if (operation.current || discardPromptPending.current || !canOrder || !ordersLoaded
      || medicineEditor || p.status !== "DRAFT" || !p.discardToken) return;
    const expectedToken = p.discardToken;
    discardPromptPending.current = true;
    try {
      const approved = await dialogs.confirm({
        title: lastMedicine ? "Delete " + lastMedicine + "?" : "Cancel this prescription?",
        description: lastMedicine
          ? "This is the last medicine. Removing it cancels this unsigned prescription. Previously signed prescriptions stay unchanged."
          : "This unsigned prescription will be cancelled. Its audit history and any signed prescription are preserved.",
        variant: "danger", cancelLabel: "Keep", confirmLabel: lastMedicine ? "Delete medicine" : "Cancel prescription",
      });
      if (!approved || operation.current) return;
      await run(async () => {
        const discarded = await discardSavedPrescription(queueEntryId, p.id, expectedToken).catch(async cause => {
          const verified = await listPrescriptions(queueEntryId).catch(() => null);
          const record = verified?.find(item => item.id === p.id && item.patientVisitId === p.patientVisitId && item.status === "DISCARDED");
          if (record) return record;
          throw cause;
        });
        if (discarded.id !== p.id || discarded.patientVisitId !== p.patientVisitId || discarded.status !== "DISCARDED") throw new Error("Cancellation could not be verified.");
        setPrescriptions(current => current.map(record => record.id === discarded.id ? discarded : record));
      }, lastMedicine ? "Medicine deleted." : "Prescription cancelled.", true);
    } finally { discardPromptPending.current = false; }
  }

  async function deleteMedicine(p: Prescription, index: number) {
    if (!actions.canEdit || medicineEditor || operation.current || discardPromptPending.current || !p.items[index]) return;
    if (p.items.length === 1) { await discardPersistedDraft(p, p.items[index].medicineName); return; }
    discardPromptPending.current = true;
    try {
      if (!await dialogs.confirm({
        title: "Delete " + p.items[index].medicineName + "?",
        description: "Remove this medicine from the unsigned prescription.",
        variant: "danger", cancelLabel: "Keep", confirmLabel: "Delete medicine",
      })) return;
      await saveDraft(p.items.filter((_, i) => i !== index), p.notes ?? "", p);
    } finally { discardPromptPending.current = false; }
  }

  async function editNotes(p: Prescription) {
    if (!actions.canEdit || medicineEditor || operation.current || discardPromptPending.current) return;
    discardPromptPending.current = true;
    try {
      const notes = await dialogs.prompt({
        title: "Prescription notes", description: "Optional instructions for the entire prescription.",
        confirmLabel: "Save notes", cancelLabel: "Cancel",
        field: { name: "notes", label: "Notes", type: "textarea", defaultValue: p.notes ?? "", maxLength: 5000 },
      });
      if (notes !== null && notes !== (p.notes ?? "")) await saveDraft(p.items, notes, p);
    } finally { discardPromptPending.current = false; }
  }

  async function signSavedPrescription(p: Prescription) {
    if (!actions.showSign || operation.current || discardPromptPending.current || !p.discardToken || !canSignDraft(p, prescriptions)) return;
    discardPromptPending.current = true;
    try {
      const approved = await dialogs.confirm({
        title: "Sign prescription?",
        description: p.supersedesPrescriptionId
          ? "The updated prescription becomes current. The earlier signed prescription stays in history."
          : "Confirm the medicines and instructions. Once signed, the prescription cannot be edited.",
        details: [{ label: "Patient", value: patientName }, { label: "Medicines", value: String(p.items.length) }],
        confirmLabel: "Sign prescription", cancelLabel: "Review again",
      });
      if (!approved || operation.current) return;
      await run(async () => {
        const signed = await signPrescription(queueEntryId, p.id, p.discardToken!);
        if (signed.id !== p.id || signed.patientVisitId !== p.patientVisitId || signed.status !== "SIGNED") throw new Error("Prescription signing could not be verified.");
        setPrescriptions(current => current.map(record => record.id === signed.id ? signed : record));
      }, "Prescription signed.", true);
    } finally { discardPromptPending.current = false; }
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
      setInvestigationEditorOpen(false);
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
      setReferralEditorOpen(false);
    }
  }
  return (
    <section
      className="clinical-orders"
      aria-label="Prescription, investigation and referral orders"
    >
      {(investigationDirty || referralDirty) && <p className="treatment-unsaved" role="status">Unsaved treatment changes. Save or clear them before signing the consultation.</p>}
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
      <div id="signature-panel-prescriptions" role="tabpanel" aria-labelledby="signature-tab-prescriptions" hidden={activeSection !== "prescriptions"}>
        <div id="doctor-treatment-prescriptions" className="clinical-orders-content prescription-workspace treatment-medicines rx-simple-workspace rx-compact-workspace">
          {!ordersLoaded && <p className="clinical-orders-alert" role="status">Prescription status is not verified. Reopen this visit if loading does not finish.</p>}
          {ambiguousHistory && <p className="clinical-orders-alert" role="alert">Prescription history needs review. Editing and signing are blocked.</p>}
          {invalidDraft && !ambiguousHistory && <p className="clinical-orders-alert" role="alert">This draft cannot be signed. Review it before cancelling or starting again.</p>}
          {savedDrafts.length > 1 && <p className="clinical-orders-alert" role="alert">Multiple saved drafts exist. Review them below before continuing.</p>}

          {actions.showEditor && <section className="rx-compact-card">
            <header className="rx-compact-header">
              <div><h3>{latestSigned ? "Updated prescription" : "Prescription"}</h3>
                {activeDraft && <small>{busy ? "Saving…" : ordersLoaded ? "Saved · Not signed" : "Last loaded · Not verified"}</small>}
              </div>
              <div className="rx-compact-actions">
                {actions.showEdits && <button type="button" className="button-primary rx-add-medicine" disabled={!actions.canAdd} onClick={() => openMedicine(null)}>+ Add medicine</button>}
                {activeDraft && actions.canEdit && <details className="rx-compact-menu"><summary aria-label="More prescription actions" title="More prescription actions">⋯</summary>
                  <div><button type="button" onClick={() => void discardPersistedDraft(activeDraft)}>Cancel prescription</button></div>
                </details>}
              </div>
            </header>
            {activeDraft?.items.length ? <MedicineTable items={activeDraft.items}
              disabled={!actions.canEdit} onEdit={actions.showEdits ? openMedicine : undefined}
              onDelete={actions.showEdits ? index => void deleteMedicine(activeDraft, index) : undefined} />
              : <p className="rx-compact-empty">No medicines added.</p>}
            {activeDraft && <div className="rx-compact-notes">
              {activeDraft.notes && <p><strong>Notes: </strong>{activeDraft.notes}</p>}
              {actions.canEdit && <button type="button" className="rx-text-action" onClick={() => void editNotes(activeDraft)}>{activeDraft.notes ? "Edit notes" : "+ Add notes"}</button>}
              {actions.showSign && <button type="button" className="button-primary" onClick={() => void signSavedPrescription(activeDraft)}>Sign prescription</button>}
            </div>}
          </section>}

          {latestSigned && <section className="rx-compact-card" aria-label="Current signed prescription">
            <header className="rx-compact-header">
              <div><h3>Current prescription</h3><small>{ordersLoaded ? "Signed" : "Last loaded · Not verified"} · Version {latestSigned.revision}</small></div>
              <div className="rx-compact-actions">
                <button type="button" className="button-secondary" disabled={busy || Boolean(medicineEditor)} onClick={() => void printPrescription(latestSigned)}>Print</button>
                {actions.showUpdate && <button type="button" className="button-primary" onClick={() => void replace(latestSigned)}>Update prescription</button>}
              </div>
            </header>
            {editableDraft ? <details className="rx-compact-previous"><summary>View current signed medicines ({latestSigned.items.length})</summary>
              <MedicineTable items={latestSigned.items} />{latestSigned.notes && <p className="rx-compact-signed-notes">{latestSigned.notes}</p>}
            </details> : <><MedicineTable items={latestSigned.items} />{latestSigned.notes && <p className="rx-compact-signed-notes">{latestSigned.notes}</p>}</>}
          </section>}

          {medicineEditor && <MedicineDrawer item={medicineEditor.item} editing={medicineEditor.index !== null}
            busy={busy} saveError={error} canSave={ordersLoaded && canOrder} onApply={applyMedicine} onDismiss={() => { if (!operation.current) setMedicineEditor(null); }} />}

          {!editableDraft && savedDrafts.length > 0 && <section className="clinical-order-history" aria-label="Saved drafts requiring review">
            <h5>Drafts requiring review</h5>
            {savedDrafts.map(p => <article className="clinical-order-record" key={p.id}>
              <details><summary><strong>Draft v{p.revision}</strong><span>{p.items.length} medicine(s)</span></summary><PrescriptionDetails prescription={p} /></details>
              <div className="rx-simple-actions"><button type="button" className="button-secondary rx-discard-saved" disabled={busy || !canOrder || !ordersLoaded || Boolean(medicineEditor) || !p.discardToken} onClick={() => void discardPersistedDraft(p)}>Cancel prescription</button></div>
            </article>)}
          </section>}
          {!actions.showEditor && !latestSigned && !savedDrafts.length && !ambiguousHistory && ordersLoaded && <p className="prescription-empty">No prescription recorded for this visit.</p>}

          {historicalPrescriptions.length > 0 && <details className="rx-simple-history">
            <summary>Prescription history <span>{historicalPrescriptions.length}</span></summary>
            <div className="clinical-order-history">
              {historicalPrescriptions.map(p => <article className="clinical-order-record" key={p.id}>
                <details><summary><strong>Prescription v{p.revision}</strong>
                  <span className={`clinical-order-badge ${p.status === "SIGNED" ? "historical" : p.status.toLowerCase()}`}>{prescriptionVersionLabel(p, prescriptions)}</span>
                  <span>{p.items.length} {p.items.length === 1 ? "medicine" : "medicines"}</span></summary>
                  <PrescriptionDetails prescription={p} versionLabel={prescriptionVersionLabel(p, prescriptions)} />
                </details>
                {p.status === "SIGNED" ? <div className="rx-simple-actions"><button type="button" className="button-secondary" disabled={busy || Boolean(medicineEditor)} onClick={() => void printPrescription(p)}>Print historical record</button></div>
                  : <small className="rx-discarded-notice">Cancelled · Not valid for treatment or printing</small>}
              </article>)}
            </div>
          </details>}
        </div>
      </div>
      {printing && createPortal(
        <section className="rx-print-document" aria-label="Printable signed prescription">
          <h1>GBK HealthCare</h1>
          <h2>{printing.label === "CURRENT SIGNED" ? "Current signed prescription" : "Historical signed prescription — not for dispensing as the current prescription"}</h2>
          <p>{patientName} &middot; Patient #{patientId} &middot; Visit #{printing.prescription.patientVisitId} &middot; Doctor #{printing.prescription.doctorId}</p>
          <PrescriptionDetails prescription={printing.prescription} versionLabel={printing.label} />
        </section>, document.body)}
      <div id="signature-panel-tests" role="tabpanel" aria-labelledby="signature-tab-tests" hidden={activeSection !== "tests"}>
        <header className="signature-mast"><div className="signature-mast-title"><span className="signature-order-mark" aria-hidden="true">+</span><div><h3>Tests &amp; referrals</h3><small>{investigations.length} {investigations.length === 1 ? "test" : "tests"} · {referrals.length} {referrals.length === 1 ? "referral" : "referrals"}</small></div></div><div className="signature-mast-badges">{consultationSigned && <span className="signature-mast-status">{checkoutLabel}</span>}<span className="signature-mast-status">{investigationEditorOpen || referralEditorOpen ? "Entry in progress" : ordersLoaded ? "Orders" : error ? "Unavailable" : "Loading"}</span></div></header>
        <div className="signature-order-sections">
        <section id="doctor-treatment-investigations" className="signature-order-section">
          <div className="signature-order-section-head"><div><h5 tabIndex={-1}>Lab &amp; diagnostic tests</h5><small>{investigations.length} recorded{investigationDirty ? " · Unsaved changes" : ""}</small></div><button type="button" className="button-primary" disabled={busy || !canOrder || !ordersLoaded || investigationEditorOpen || referralEditorOpen} aria-expanded={investigationEditorOpen} aria-controls="signature-investigation-editor" onClick={() => { setInvestigationEditorOpen(true); requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#signature-investigation-editor input[name=name]")?.focus()); }}>+ Add test</button></div>
          <div className="signature-order-entry" id="signature-investigation-editor" hidden={!investigationEditorOpen}>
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
            <div className="clinical-order-actions"><button type="reset" disabled={busy} onClick={() => { setInvestigationDirty(false); setInvestigationEditorOpen(false); }}>Cancel</button><button type="submit" className="button-primary" disabled={busy || !canOrder || !ordersLoaded}>Add test order</button></div>
          </form></div>
          <div className="clinical-order-history signature-order-list">
            {investigations.length === 0 && <p className="signature-empty">{ordersLoaded ? "No tests ordered for this visit" : "Loading test orders…"}</p>}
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
        </section>
      <section id="doctor-treatment-referrals" className="signature-order-section">
        <div className="signature-order-section-head"><div><h5 tabIndex={-1}>Specialist referrals</h5><small>{referrals.length} recorded{referralDirty ? " · Unsaved changes" : ""}</small></div><button type="button" className="button-primary" disabled={busy || !canOrder || !ordersLoaded || investigationEditorOpen || referralEditorOpen} aria-expanded={referralEditorOpen} aria-controls="signature-referral-editor" onClick={() => { setReferralEditorOpen(true); requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#signature-referral-editor input[name=specialty]")?.focus()); }}>+ Add referral</button></div>
        <div className="signature-order-entry" id="signature-referral-editor" hidden={!referralEditorOpen}>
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
            <div className="clinical-order-actions"><button type="reset" disabled={busy} onClick={() => { setReferralDirty(false); setReferralEditorOpen(false); }}>Cancel</button><button type="submit" className="button-primary" disabled={busy || !canOrder || !ordersLoaded}>Create referral</button></div>
          </form></div>
          <div className="clinical-order-history signature-order-list">
            {referrals.length === 0 && <p className="signature-empty">{ordersLoaded ? "No referrals recorded for this visit" : "Loading referrals…"}</p>}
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
        </section>
        </div>
      </div>
    </section>
  );
}
export default ClinicalOrdersPanel;
