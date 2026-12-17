import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MEDICINE_SEARCH_LIMIT, searchMedicineCatalogue, type MedicineCatalogueItem, type PrescriptionItem } from "../api/clinicalOrders";
import { API_BASE_URL } from "../config/api";
import ConsultationDialog from "./ConsultationDialog";
import "./MedicineDrawer.css";

// The imported catalogue is restricted to synthetic local testing until clinical and licensing sign-off.
const catalogueEnabled = import.meta.env.DEV &&
  /^http:\/\/(localhost|127\.0\.0\.1):5000\/?$/.test(API_BASE_URL);
const frequencyOptions = ["Morning", "Afternoon", "Night", "Morning and night", "Three times daily", "As needed"];
const frequencyCounts: Record<string, number> = { "Once daily": 1, "Twice daily": 2, Morning: 1, Afternoon: 1, Night: 1, "Three times daily": 3, "Morning and night": 2 };
const routes = ["Oral", "Topical", "Ophthalmic", "Otic", "Nasal", "Inhalation", "Intravenous", "Intramuscular", "Subcutaneous", "Rectal", "Vaginal", "Sublingual", "Buccal", "Transdermal"];
const durationOptions = [3, 5, 7, 10, 15, 30];

export default function MedicineDrawer({ item, editing, busy, saveError, canSave, onApply, onDismiss }: {
  item: PrescriptionItem;
  editing: boolean;
  busy: boolean;
  saveError: string;
  canSave: boolean;
  onApply: (item: PrescriptionItem) => Promise<void>;
  onDismiss: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(item);
  const [quantity, setQuantity] = useState(!editing || item.quantity == null ? "" : String(item.quantity));
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(true);
  const [selected, setSelected] = useState<MedicineCatalogueItem | null>(null);
  const [results, setResults] = useState<MedicineCatalogueItem[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [resultQuery, setResultQuery] = useState("");
  const [retry, setRetry] = useState(0);
  const doseRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [customFrequency, setCustomFrequency] = useState(editing && !frequencyOptions.includes(item.frequency));
  const [customDuration, setCustomDuration] = useState(editing && !durationOptions.some(d => item.duration === `${d} days`));
  const [customRoute, setCustomRoute] = useState(editing && !routes.includes(item.route));
  const [quantityOverride, setQuantityOverride] = useState(editing);
  const [error, setError] = useState("");
  const tablet = ["tablet", "oral tablet"].includes(selected?.dosageForm.trim().toLowerCase() ?? "");
  const wholeTabletQuantity = /^[1-9][0-9]*\s+tablets?$/i.test(draft.dosage.trim());
  // A catalogue form does not establish that a particular tablet can be split.
  const doseOptions = tablet ? ["1 tablet", "2 tablets"] : [];
  const wholeDose = draft.dosage === "1 tablet" ? 1 : draft.dosage === "2 tablets" ? 2 : 0;
  const dayCount = durationOptions.find(d => draft.duration === `${d} days`);
  const administrations = Object.prototype.hasOwnProperty.call(frequencyCounts, draft.frequency) ? frequencyCounts[draft.frequency] : 0;
  const calculated = tablet && draft.route === "Oral" && wholeDose && dayCount && administrations
    ? wholeDose * dayCount * administrations : null;
  const autoQuantity = calculated !== null && !quantityOverride;
  const effectiveQuantity = autoQuantity ? String(calculated) : quantity;
  const term = query.trim();
  useEffect(() => {
    if (manual) {
      const frame = window.requestAnimationFrame(() => nameRef.current?.focus());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [manual]);
  useEffect(() => {
    if (!catalogueEnabled || manual || selected || term.length < 2) return;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const data = await searchMedicineCatalogue(term, controller.signal);
        if (!active) return;
        setResults(data);
        setResultQuery(term);
        setStatus("ready");
      } catch {
        if (active && !controller.signal.aborted) setStatus("error");
      }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [term, manual, selected, retry]);

  function update(key: "medicineName" | "dosage" | "route" | "frequency" | "duration" | "startDate" | "instructions", value: string) {
    setDraft(old => ({ ...old, [key]: value }));
    if (["dosage", "route", "frequency", "duration"].includes(key) && draft[key] !== value) { setQuantity(""); setQuantityOverride(false); }
  }
  function changeQuery(value: string) {
    setQuery(value);
    if (value.trim() === term) return;
    setResults([]); setResultQuery("");
    setStatus(value.trim().length >= 2 ? "loading" : "idle");
  }
  function choose(medicine: MedicineCatalogueItem) {
    // Catalogue strength and route are reference metadata, not prescribed instructions.
    const name = medicine.medicineName;
    if (!name || name.length > 180) return;
    setSelected(medicine);
    setDraft(old => ({ ...old, medicineName: name, dosage: "", route: "", frequency: "", duration: "", instructions: "" }));
    setQuantity(""); setQuantityOverride(false); setCustomFrequency(false); setCustomDuration(false); setCustomRoute(false); setError("");
    window.requestAnimationFrame(() => doseRef.current?.focus());
  }
  function switchToManual() {
    setManual(true); setSelected(null); setResults([]); setResultQuery(""); setStatus("idle");
    setDraft(old => ({ ...old, medicineName: "", dosage: "", route: "", frequency: "", duration: "", instructions: "" }));
    setQuantity(""); setQuantityOverride(false); setCustomFrequency(false); setCustomDuration(false); setCustomRoute(false); setError("");
  }
  function resetSearch() {
    setManual(false); setSelected(null); setQuery(""); setResults([]); setResultQuery(""); setStatus("idle"); setError("");
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canSave) return;
    setError("");
    if ((!manual && !selected) || ![draft.medicineName, draft.dosage, draft.route, draft.frequency, draft.duration, draft.startDate].every(value => value?.trim())) {
      setError("Complete medicine, dose, route, frequency, duration and start date."); return;
    }
    if (!/\p{L}/u.test(draft.route)) { setError("Enter a valid administration route."); return; }
    const amount = Number(effectiveQuantity);
    if (!/^\d+(?:\.\d{1,2})?$/.test(effectiveQuantity) || !Number.isFinite(amount) || amount < 0.01 || amount > 99999.99) {
      setError("Enter a quantity from 0.01 to 99999.99, with up to two decimal places."); return;
    }
    if (wholeTabletQuantity && !Number.isInteger(amount)) { setError("Enter a whole-number quantity for a whole-tablet dose."); return; }
    void onApply({ ...draft, quantity: amount });
  }

  return <ConsultationDialog title={editing ? "Edit medicine" : "Add medicine"} variant="review" busy={busy} onDismiss={onDismiss}
    actions={<><button type="button" className="button-secondary" disabled={busy} onClick={onDismiss}>Cancel</button>
      <button type="submit" form={formId} className="button-primary" disabled={busy || !canSave || (!manual && !selected)}>{busy ? "Saving…" : "Save medicine"}</button></>}>
    <form id={formId} className="medicine-drawer-form gbk-med-form rx-compact-form" onSubmit={apply}>
      <fieldset disabled={busy || !canSave} className="rx-compact-fields">
      {catalogueEnabled && manual && <div className="gbk-med-mode">
        <span>Manual entry</span>
        <button type="button" className="gbk-med-link" onClick={resetSearch}>Search Medicine Master (test only)</button>
      </div>}
      {catalogueEnabled && !manual && <section className="gbk-med-section medicine-wide">
        <div className="gbk-med-heading"><div><strong>Medicine Master</strong><small>Search by brand, generic name or catalogue code</small></div><span className="gbk-med-tag">TEST ONLY</span></div>
        <p className="gbk-med-warning">Indian drug catalogue (C-DAC / NRCeS). Synthetic testing only; source licence status is not proof of current approval.</p>
        {selected ? <div className="gbk-med-selected">
            <div className="gbk-med-result-copy">
              <strong>{selected.medicineName}</strong>
              <small>{selected.genericName}</small>
              <small>{[selected.manufacturer, selected.dosageForm, selected.administrationRoutes].filter(Boolean).join(" · ")}</small>
              <small>Code {selected.medicineCode} · Source {selected.sourceVersion}</small>
              <small>Source licence status: {selected.sourceLicenceStatus}</small>
            </div>
            <button type="button" className="gbk-med-link" onClick={resetSearch}>Change medicine</button>
          </div> : <>
            <label htmlFor={`${formId}-search`}>Search medicines</label>
            <input id={`${formId}-search`} type="search" placeholder="e.g. Dolo 650 or Acetaminophen" value={query} maxLength={100} autoComplete="off" onChange={event => changeQuery(event.target.value)} />
            <div className="gbk-med-search-actions">
              <div className="gbk-med-status" role="status" aria-live="polite">
                {term.length < 2 ? "Enter at least 2 characters." : status === "error" ? "Search unavailable. Retry or enter manually." : status !== "ready" || resultQuery !== term ? "Searching…" : results.length === 0 ? "No medicines found. Try another name or enter manually." : results.length === MEDICINE_SEARCH_LIMIT ? `Showing up to ${MEDICINE_SEARCH_LIMIT} results. Refine the name or strength for more precise results.` : `${results.length} result${results.length === 1 ? "" : "s"}`}
              </div>
              <button type="button" className="gbk-med-link" onClick={switchToManual}>Enter medicine manually</button>
            </div>
            {status === "error" && <button type="button" className="gbk-med-link" onClick={() => { setStatus("loading"); setRetry(old => old + 1); }}>Retry search</button>}
            {status === "ready" && resultQuery === term && <div className="gbk-med-results">
              {results.map(medicine => <button type="button" key={medicine.medicineCode} className="gbk-med-result" disabled={!medicine.medicineName || medicine.medicineName.length > 180} onClick={() => choose(medicine)}>
                <span className="gbk-med-result-copy">
                  <strong>{medicine.medicineName}</strong>
                  {medicine.genericName !== medicine.medicineName && <small>{medicine.genericName}</small>}
                  <small>{[medicine.manufacturer, medicine.dosageForm, medicine.administrationRoutes].filter(Boolean).join(" · ")}</small>
                  <small>Code {medicine.medicineCode} · Licence status: {medicine.sourceLicenceStatus}</small>
                </span>
                <span aria-hidden="true">+</span>
              </button>)}
            </div>}
          </>}
      </section>}
      {(manual || selected) && <>
        <section className="gbk-med-section medicine-wide">
          {manual && <label className="gbk-med-name">Medicine name<input ref={nameRef} name="medicineName" required maxLength={180} value={draft.medicineName} placeholder="Enter medicine name" onChange={event => update("medicineName", event.target.value)} /></label>}
          <div className="rx-form-grid">
            <label>Dose<input ref={doseRef} required maxLength={120} value={draft.dosage} placeholder="Dose and unit" onChange={event => update("dosage", event.target.value)} />
              {doseOptions.length > 0 && <span className="rx-dose-shortcuts">{doseOptions.map(value => <button type="button" key={value} className="gbk-med-link" onClick={() => update("dosage", value)}>{value}</button>)}</span>}
            </label>
            <label>Route<select required value={customRoute ? "__custom" : draft.route} onChange={event => { setCustomRoute(event.target.value === "__custom"); update("route", event.target.value === "__custom" ? "" : event.target.value); }}>
              <option value="">Select route</option>{routes.map(value => <option key={value}>{value}</option>)}<option value="__custom">Other</option>
            </select>{customRoute && <input aria-label="Custom route" required maxLength={80} value={draft.route} onChange={event => update("route", event.target.value)} />}</label>
            <label>Frequency<select required value={customFrequency ? "__custom" : draft.frequency} onChange={event => { setCustomFrequency(event.target.value === "__custom"); update("frequency", event.target.value === "__custom" ? "" : event.target.value); }}>
              <option value="">Select frequency</option>{frequencyOptions.map(value => <option key={value}>{value}</option>)}<option value="__custom">Other</option>
            </select>{customFrequency && <input aria-label="Custom frequency" required maxLength={120} value={draft.frequency} onChange={event => update("frequency", event.target.value)} />}</label>
            <label>Duration<select required value={customDuration ? "__custom" : draft.duration} onChange={event => { setCustomDuration(event.target.value === "__custom"); update("duration", event.target.value === "__custom" ? "" : event.target.value); }}>
              <option value="">Select duration</option>{durationOptions.map(days => <option key={days}>{days} days</option>)}<option value="__custom">Other</option>
            </select>{customDuration && <input aria-label="Custom duration" required maxLength={80} value={draft.duration} onChange={event => update("duration", event.target.value)} />}</label>
            <label>Quantity<input name="quantity" type="number" min={wholeTabletQuantity ? 1 : 0.01} max={wholeTabletQuantity ? 99999 : 99999.99} step={wholeTabletQuantity ? 1 : 0.01} required value={effectiveQuantity} onChange={event => { setQuantityOverride(true); setQuantity(event.target.value); }} />
              {autoQuantity && <small>Calculated quantity — review before saving.</small>}
              {calculated !== null && quantityOverride && <button className="gbk-med-link" type="button" onClick={() => setQuantityOverride(false)}>Use calculated quantity: {calculated}</button>}
            </label>
            <label>Start date<input type="date" required value={draft.startDate ?? ""} onChange={event => update("startDate", event.target.value)} /></label>
            <label className="medicine-wide">Instructions (optional)<textarea rows={2} maxLength={4000} value={draft.instructions ?? ""} onChange={event => update("instructions", event.target.value)} /></label>
          </div>
          {error && <p role="alert" className="gbk-med-warning">{error}</p>}
        </section>
      </>}
      </fieldset>
      {saveError && <p role="alert" className="gbk-med-warning">{saveError}</p>}
    </form>
  </ConsultationDialog>;
}
