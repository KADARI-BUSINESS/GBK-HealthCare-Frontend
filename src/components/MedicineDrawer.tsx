import { useId, useState, type FormEvent } from "react";
import type { PrescriptionItem } from "../api/clinicalOrders";
import ConsultationDialog from "./ConsultationDialog";

const textFields = [
  ["medicineName", "Medicine name", 180],
  ["dosage", "Dosage", 120],
  ["route", "Route", 80],
  ["frequency", "Frequency", 120],
  ["duration", "Duration", 80],
] as const;

export default function MedicineDrawer({ item, editing, onApply, onDismiss }: {
  item: PrescriptionItem;
  editing: boolean;
  onApply: (item: PrescriptionItem) => void;
  onDismiss: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(item);
  const [quantity, setQuantity] = useState(item.quantity == null ? "" : String(item.quantity));

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onApply({ ...draft, quantity: Number(quantity) });
  }

  return <ConsultationDialog title={editing ? "Edit medicine" : "Add medicine"} variant="drawer" onDismiss={onDismiss}
    actions={<>
      <button type="button" className="button-secondary" onClick={onDismiss}>Cancel</button>
      <button type="submit" form={formId} className="button-primary">{editing ? "Apply changes" : "Add to prescription"}</button>
    </>}>
    <form id={formId} className="medicine-drawer-form" onSubmit={apply}>
      {textFields.map(([key, label, limit]) => <label key={key} className={key === "medicineName" ? "medicine-wide" : undefined}>
        {label}
        <input name={key} required pattern={".*\\S.*"} maxLength={limit} value={draft[key]}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
      </label>)}
      <label>Quantity
        <input name="quantity" type="number" min="0.01" max="99999.99" step="0.01" required value={quantity}
          onChange={(event) => setQuantity(event.target.value)} />
      </label>
      <label>Start date
        <input name="startDate" type="date" required value={draft.startDate ?? ""}
          onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} />
      </label>
      <label className="medicine-wide">Administration instructions
        <textarea name="instructions" rows={3} maxLength={4000} value={draft.instructions ?? ""}
          onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} />
      </label>
    </form>
  </ConsultationDialog>;
}
