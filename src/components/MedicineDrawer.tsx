import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MEDICINE_SEARCH_LIMIT, searchMedicineCatalogue, type MedicineCatalogueItem, type PrescriptionItem } from "../api/clinicalOrders";
import { API_BASE_URL } from "../config/api";
import ConsultationDialog from "./ConsultationDialog";
import "./MedicineDrawer.css";

// The imported catalogue is restricted to synthetic local testing until clinical and licensing sign-off.
const catalogueEnabled = import.meta.env.DEV &&
  /^http:\/\/(localhost|127\.0\.0\.1):5000\/?$/.test(API_BASE_URL);
const frequencyOptions = ["Morning", "Afternoon", "Night", "Morning and night", "Three times daily", "As needed"];
const frequencyTiming: Record<string, string> = { Morning: "1-0-0", Afternoon: "0-1-0", Night: "0-0-1", "Morning and night": "1-0-1", "Three times daily": "1-1-1", "As needed": "SOS" };
const frequencyCounts: Record<string, number> = { "Once daily": 1, "Twice daily": 2, Morning: 1, Afternoon: 1, Night: 1, "Three times daily": 3, "Morning and night": 2 };
const routes = ["Oral", "Topical", "Ophthalmic", "Otic", "Nasal", "Inhalation", "Intravenous", "Intramuscular", "Subcutaneous", "Rectal", "Vaginal", "Sublingual", "Buccal", "Transdermal"];
const durationOptions = [3, 5, 7, 10, 15, 30];
const foodOptions = ["Before food", "After food", "With food"];

export default function MedicineDrawer({ item, editing, onApply, onDismiss }: {
  item: PrescriptionItem;
  editing: boolean;
  onApply: (item: PrescriptionItem) => void;
  onDismiss: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(item);
  const [quantity, setQuantity] = useState(!editing || item.quantity == null ? "" : String(item.quantity));
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(editing || !catalogueEnabled);
  const [selected, setSelected] = useState<MedicineCatalogueItem | null>(null);
  const [results, setResults] = useState<MedicineCatalogueItem[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [resultQuery, setResultQuery] = useState("");
  const [retry, setRetry] = useState(0);
  const doseRef = useRef<HTMLInputElement>(null);
  const [advanced, setAdvanced] = useState(!item.startDate);
  const [customDose, setCustomDose] = useState(editing);
  const [customFrequency, setCustomFrequency] = useState(editing && !frequencyOptions.includes(item.frequency));
  const [customDuration, setCustomDuration] = useState(editing && !durationOptions.some(d => item.duration === `${d} days`));
  const [customRoute, setCustomRoute] = useState(editing && !routes.includes(item.route));
  const [quantityOverride, setQuantityOverride] = useState(editing);
  const [routeEditing, setRouteEditing] = useState(false);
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
  const routeOptions = routes;
  const term = query.trim();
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
    setQuantity(""); setQuantityOverride(false); setRouteEditing(false); setCustomDose(false); setCustomFrequency(false); setCustomDuration(false); setCustomRoute(false); setAdvanced(!draft.startDate); setError("");
    window.requestAnimationFrame(() => doseRef.current?.focus());
  }
  function switchToManual() {
    setManual(true); setSelected(null); setResults([]); setResultQuery(""); setStatus("idle");
    setDraft(old => ({ ...old, medicineName: "", dosage: "", route: "", frequency: "", duration: "", instructions: "" }));
    setQuantity(""); setQuantityOverride(false); setRouteEditing(false); setCustomDose(true); setCustomFrequency(false); setCustomDuration(false); setCustomRoute(false); setError("");
  }
  function resetSearch() {
    setManual(false); setSelected(null); setQuery(""); setResults([]); setResultQuery(""); setStatus("idle"); setError("");
  }
  function appendFood(value: string) {
    setDraft(old => {
      const lines = (old.instructions ?? "").split("\n");
      const remaining = lines.filter(line => !foodOptions.includes(line.trim()));
      const next = [...remaining.filter(Boolean), value].join("\n");
      return next.length <= 4000 ? { ...old, instructions: next } : old;
    });
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if ((!manual && !selected) || ![draft.medicineName, draft.dosage, draft.route, draft.frequency, draft.duration, draft.startDate].every(value => value?.trim())) {
      if (!draft.startDate) setAdvanced(true);
      setError("Complete medicine, dose, route, frequency, duration and start date."); return;
    }
    if (!/\p{L}/u.test(draft.route)) { setError("Enter a valid administration route."); return; }
    const amount = Number(effectiveQuantity);
    if (!/^\d+(?:\.\d{1,2})?$/.test(effectiveQuantity) || !Number.isFinite(amount) || amount < 0.01 || amount > 99999.99) {
      setError("Enter a quantity from 0.01 to 99999.99, with up to two decimal places."); return;
    }
    if (wholeTabletQuantity && !Number.isInteger(amount)) { setError("Enter a whole-number quantity for a whole-tablet dose."); return; }
    onApply({ ...draft, quantity: amount });
  }

  return <ConsultationDialog title={editing ? "Edit medicine" : "Add medicine"} variant="review" onDismiss={onDismiss}
    actions={<>
      <button type="button" className="button-secondary" onClick={onDismiss}>Cancel</button>
      <button type="submit" form={formId} className="button-primary" disabled={!manual && !selected}>{editing ? "Apply changes" : "Add to prescription"}</button>
    </>}>
    <form id={formId} className="medicine-drawer-form gbk-med-form" onSubmit={apply}>
      {catalogueEnabled && <section className="gbk-med-section medicine-wide">
        <div className="gbk-med-heading"><div><strong>Medicine Master</strong><small>Search by brand, generic name or catalogue code</small></div><span className="gbk-med-tag">TEST ONLY</span></div>
        <p className="gbk-med-warning">Indian drug catalogue (C-DAC / NRCeS). Synthetic testing only; source licence status is not proof of current approval.</p>
        {manual ? <button type="button" className="gbk-med-link" onClick={resetSearch}>Search Medicine Master instead</button>
          : selected ? <div className="gbk-med-selected">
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
          {manual && <label>Medicine name<input name="medicineName" required maxLength={180} value={draft.medicineName} onChange={event => update("medicineName", event.target.value)} /></label>}
          <div className="gbk-med-quick-grid">
            <div className="gbk-med-choice"><label>1. Dose</label>
              {doseOptions.length > 0 && <div className="gbk-med-chips">{doseOptions.map(value => <button type="button" key={value} aria-pressed={!customDose && draft.dosage === value} onClick={() => { setCustomDose(false); update("dosage", value); }}>{value}</button>)}<button type="button" aria-pressed={customDose} onClick={() => { setCustomDose(true); update("dosage", ""); }}>Custom</button></div>}
              {(customDose || !doseOptions.length) && <input aria-label="Prescribed dose and unit" ref={doseRef} required maxLength={120} value={draft.dosage} placeholder={selected?.dosageForm.toLowerCase().includes("liquid") ? "Dose in mL (as prescribed)" : selected?.dosageForm.toLowerCase().includes("drop") ? "Dose and unit (as prescribed)" : "Dose and unit"} onChange={event => update("dosage", event.target.value)} />}
            </div>
            <div className="gbk-med-choice"><label>2. Frequency</label>
              <div className="gbk-med-chips gbk-med-frequency">{frequencyOptions.map(value => <button type="button" key={value} aria-pressed={!customFrequency && draft.frequency === value} onClick={() => { setCustomFrequency(false); update("frequency", value); }}><strong>{frequencyTiming[value]}</strong><small>{value}</small></button>)}<button type="button" aria-pressed={customFrequency} onClick={() => { setCustomFrequency(true); update("frequency", ""); }}>Custom</button></div>
              <small>Timing marks indicate scheduled administrations, not dose amounts.</small>
              {customFrequency && <input aria-label="Custom frequency" required maxLength={120} value={draft.frequency} onChange={event => update("frequency", event.target.value)} />}
            </div>
            <div className="gbk-med-choice"><label>3. Duration</label>
              <div className="gbk-med-chips">{durationOptions.map(days => <button type="button" key={days} aria-pressed={!customDuration && draft.duration === `${days} days`} onClick={() => { setCustomDuration(false); update("duration", `${days} days`); }}>{days} days</button>)}<button type="button" aria-pressed={customDuration} onClick={() => { setCustomDuration(true); update("duration", ""); }}>Custom</button></div>
              {customDuration && <input aria-label="Custom duration" required maxLength={80} value={draft.duration} onChange={event => update("duration", event.target.value)} />}
            </div>
            <div className="gbk-med-choice"><label>Food instructions (optional)</label>
              <div className="gbk-med-chips">{foodOptions.map(value => <button type="button" key={value} aria-pressed={(draft.instructions ?? "").split("\n").includes(value)} onClick={() => appendFood(value)}>{value}</button>)}<button type="button" onClick={() => update("instructions", (draft.instructions ?? "").split("\n").filter(line => !foodOptions.includes(line.trim())).join("\n"))}>Clear</button></div>
            </div>
          </div>
          <div className="gbk-med-grid gbk-med-required">
            <div className="gbk-med-choice">
              <label>Route</label>
              {draft.route && !routeEditing && !customRoute ? <div className="gbk-med-value"><strong>{draft.route}</strong><button type="button" className="gbk-med-link" onClick={() => setRouteEditing(true)}>Edit</button></div> : <>
                <select aria-label="Administration route" value={customRoute ? "__custom" : draft.route} required onChange={event => { setCustomRoute(event.target.value === "__custom"); setRouteEditing(event.target.value === "__custom"); update("route", event.target.value === "__custom" ? "" : event.target.value); }}>
                  <option value="">Select route</option>{routeOptions.map(route => <option key={route} value={route}>{route}</option>)}<option value="__custom">Other route</option>
                </select>
                {customRoute && <input aria-label="Custom route" required maxLength={80} value={draft.route} onChange={event => update("route", event.target.value)} />}
              </>}
            </div>
            <div className="gbk-med-choice">
              <label>Quantity {autoQuantity ? "(calculated — review)" : "(required)"}</label>
              {autoQuantity ? <div className="gbk-med-value"><strong>{calculated} tablets</strong><button type="button" className="gbk-med-link" onClick={() => { setQuantity(String(calculated)); setQuantityOverride(true); }}>Edit</button></div> : <>
                <input aria-label="Quantity" name="quantity" type="number" min={wholeTabletQuantity ? 1 : 0.01} max={wholeTabletQuantity ? 99999 : 99999.99} step={wholeTabletQuantity ? 1 : 0.01} required value={effectiveQuantity} onChange={event => { setQuantityOverride(true); setQuantity(event.target.value); }} />
                {wholeTabletQuantity && <small>Whole tablets only.</small>}
                {calculated !== null && quantityOverride && <button className="gbk-med-link" type="button" onClick={() => setQuantityOverride(false)}>Use calculated quantity: {calculated}</button>}
              </>}
            </div>
          </div>
          <button type="button" className="gbk-med-advanced" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>{advanced ? "−" : "+"} Additional details <small>Start: {draft.startDate || "Required"}</small></button>
          {advanced && <div className="gbk-med-grid">
            <label>Start date<input type="date" required value={draft.startDate ?? ""} onChange={event => update("startDate", event.target.value)} /></label>
            <label>Special instructions<textarea rows={2} maxLength={4000} value={draft.instructions ?? ""} onChange={event => update("instructions", event.target.value)} /></label>
          </div>}
          <div className="gbk-med-summary"><strong>Review prescription</strong><small>{[draft.medicineName, draft.dosage, draft.route, draft.frequency, draft.duration, effectiveQuantity ? `Qty ${effectiveQuantity}` : ""].filter(Boolean).join(" · ")}</small>{draft.instructions && <small>{draft.instructions}</small>}</div>
          {error && <p role="alert" className="gbk-med-warning">{error}</p>}
        </section>
      </>}
    </form>
  </ConsultationDialog>;
}
