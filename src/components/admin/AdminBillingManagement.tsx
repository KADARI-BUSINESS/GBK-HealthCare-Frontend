import { scheduleEffect } from "../common/scheduleEffect";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { addServicePrice, createBillableService, decideInvoiceDiscount, getAdminInvoices, getAdminServices, getServicePriceHistory, setBillableServiceActive, updateBillableService } from "../../api/adminBilling";
import type { ServicePrice } from "../../api/adminBilling";
import type { Invoice, Service } from "../../api/billing";
import { useAppDialogs } from "../common/AppDialogContext";
import "./admin-billing.css";
import "./admin-billing-history.css";

function AdminBillingManagement() {
  const dialogs = useAppDialogs();
  const [services, setServices] = useState<Service[]>([]); const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [priceHistory, setPriceHistory] = useState<Record<number, ServicePrice[]>>({}); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [snapshotCurrent, setSnapshotCurrent] = useState(false);
  const operationPending = useRef(false);
  const billingActionsDisabled = busy || loading || !snapshotCurrent;

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const [nextServices, nextInvoices] = await Promise.all([getAdminServices(), getAdminInvoices()]);
      if (signal?.aborted) return;
      setServices(nextServices);
      setInvoices(nextInvoices);
      setSnapshotCurrent(true);
    } catch {
      if (signal?.aborted) return;
      setSnapshotCurrent(false);
      setError("Could not refresh the billing catalogue and invoices. Select Refresh to try again.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => scheduleEffect(signal => { void refresh(signal); }), [refresh]);

  async function refreshManually() {
    if (loading || operationPending.current) return;
    operationPending.current = true;
    try {
      await refresh();
    } finally {
      operationPending.current = false;
    }
  }

  async function run(action: () => Promise<unknown>, done: string): Promise<boolean> {
    if (billingActionsDisabled || operationPending.current) return false;
    operationPending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setPriceHistory({});
      setMessage(done);
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Billing administration failed.");
      return false;
    } finally {
      operationPending.current = false;
      setBusy(false);
    }
  }

  async function create(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const form = e.currentTarget; const data = new FormData(form); if (await run(() => createBillableService(String(data.get("code")), String(data.get("name")), String(data.get("description")), String(data.get("category"))), "Service added. Add its initial price version next.")) form.reset(); }
  async function toggleHistory(id: number) { if (billingActionsDisabled || operationPending.current) return; if (priceHistory[id]) { setPriceHistory(current => { const next = { ...current }; delete next[id]; return next; }); return; } operationPending.current = true; setBusy(true); setError(""); try { const result = await getServicePriceHistory(id); setPriceHistory(current => ({ ...current, [id]: result })); } catch (e) { setError(e instanceof Error ? e.message : "Could not load price history."); } finally { operationPending.current = false; setBusy(false); } }
  async function editService(service: Service) {
    await dialogs.form({
      title: "Edit billable service",
      description: "Update the service catalogue details. Previously issued invoices retain their original snapshots.",
      fields: [
        { name: "code", label: "Service code", defaultValue: service.code, maxLength: 40, required: true },
        { name: "name", label: "Service name", defaultValue: service.name, maxLength: 160, required: true },
        {
          name: "category", label: "Category", type: "select", defaultValue: service.category, required: true,
          options: [
            { value: "CONSULTATION", label: "Consultation" },
            { value: "PROCEDURE", label: "Procedure" },
            { value: "INVESTIGATION", label: "Investigation" },
            { value: "OTHER", label: "Other" },
          ],
        },
        { name: "description", label: "Description", type: "textarea", defaultValue: service.description || "", maxLength: 10000 },
      ],
      confirmLabel: "Save service",
      busyLabel: "Saving service…",
    }, values => run(
      () => updateBillableService(service.id, values.code, values.name, values.description, values.category),
      "Service details updated. Previously issued invoices retain their snapshots.",
    ));
  }
  async function addPrice(service: Service) {
    await dialogs.form({
      title: "Add service price version",
      description: "Add a new price version. Existing price versions and issued invoice amounts will be preserved.",
      fields: [
        { name: "price", label: "New unit price (₹)", type: "number", min: 0, step: "any", required: true },
        { name: "tax", label: "Tax rate percent", type: "number", min: 0, max: 100, step: "any", defaultValue: String(service.taxRatePercent ?? 0), required: true },
      ],
      confirmLabel: "Add price version",
      busyLabel: "Adding price…",
    }, values => run(
      () => addServicePrice(service.id, Number(values.price), Number(values.tax)),
      "Price version added; prior versions were preserved.",
    ));
  }
  return <section className="admin-billing"><header><div><span className="admin-billing-eyebrow">FINANCIAL OPERATIONS</span><h2>Billing catalogue & oversight</h2><p>Service prices are versioned; issued invoice amounts remain snapshots.</p></div><button type="button" disabled={busy || loading} onClick={() => void refreshManually()}>Refresh</button></header>
    {error && <p className="admin-billing-error" role="alert">{error}</p>}{message && <p className="admin-billing-success" role="status">{message}</p>}
    <div className="admin-billing-grid"><form className="admin-billing-card" onSubmit={e => void create(e)}><h3>Add billable service</h3><label>Code<input name="code" required maxLength={40}/></label><label>Name<input name="name" required maxLength={160}/></label><label>Category<select name="category"><option>CONSULTATION</option><option>PROCEDURE</option><option>INVESTIGATION</option><option>OTHER</option></select></label><label>Description<textarea name="description" maxLength={10000}/></label><button type="submit" disabled={billingActionsDisabled}>Create service</button></form>
      <section className="admin-billing-card">
        <h3>Service catalogue</h3>
        {loading ? <p role="status">Loading service catalogue…</p>
          : !snapshotCurrent ? <p>Service catalogue unavailable.</p>
            : services.length === 0 ? <p>No services configured yet.</p>
              : services.map(service => <div key={service.id}>
                <article className="admin-billing-row">
                  <div>
                    <strong>{service.name} <small>{service.code} · {service.category}</small></strong>
                    <span>{service.active ? "Active" : "Inactive"} · {service.currentPrice === null ? "No price" : `₹${service.currentPrice.toFixed(2)} (v${service.currentPriceVersion}, tax ${service.taxRatePercent}%)`}</span>
                  </div>
                  <button type="button" disabled={billingActionsDisabled} onClick={() => void addPrice(service)}>New price</button>
                  <button type="button" disabled={billingActionsDisabled} onClick={() => void editService(service)}>Edit</button>
                  <button type="button" disabled={billingActionsDisabled} onClick={() => void run(() => setBillableServiceActive(service.id, !service.active), service.active ? "Service deactivated." : "Service activated.")}>{service.active ? "Deactivate" : "Activate"}</button>
                  <button type="button" disabled={billingActionsDisabled} onClick={() => void toggleHistory(service.id)}>{priceHistory[service.id] ? "Hide price history" : "Price history"}</button>
                </article>
                {priceHistory[service.id] && <div className="admin-billing-price-history" aria-label={`Price history for ${service.name}`}>
                  {priceHistory[service.id].length === 0 ? <span>No price versions.</span>
                    : priceHistory[service.id].map(price => <span key={price.id}>v{price.version} · ₹{price.amount.toFixed(2)} · tax {price.taxRatePercent}% · {new Date(price.effectiveAt).toLocaleString()} · Admin #{price.createdByAdminId}</span>)}
                </div>}
              </div>)}
      </section>
    </div>
    <section className="admin-billing-card"><h3>Invoices and discount approvals</h3>{loading ? <p role="status">Loading invoices…</p> : !snapshotCurrent ? <p>Invoices unavailable.</p> : invoices.length === 0 ? <p>No invoices recorded.</p> : invoices.map(i => <article className="admin-billing-row" key={i.id}><div><strong>{i.invoiceNumber} · {i.patientName}</strong><span>Visit #{i.patientVisitId} · {i.status} · ₹{i.total.toFixed(2)} · balance ₹{i.outstandingAmount.toFixed(2)} · discount {i.discountStatus}</span></div>{i.discountStatus === "PENDING" && <div className="admin-billing-actions"><button type="button" disabled={billingActionsDisabled} onClick={() => void run(() => decideInvoiceDiscount(i.id, true), "Discount approved.")}>Approve discount</button><button type="button" disabled={billingActionsDisabled} onClick={() => void run(() => decideInvoiceDiscount(i.id, false), "Discount rejected.")}>Reject discount</button></div>}</article>)}</section>
  </section>;
}
export default AdminBillingManagement;
