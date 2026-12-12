import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";
import {
  addAdjustment,
  addPayment,
  BillingApiError,
  completeCheckout,
  createInvoice,
  getCheckoutQueue,
  getEncounterInvoices,
  getOutstandingInvoices,
  getServices,
  issueInvoice,
  refundPayment,
  type CheckoutQueueItem,
  type Invoice,
  type Payment,
  type Service,
  voidInvoice,
} from "../../api/billing";
import {
  beginBillingAttemptRequest,
  BillingAttemptError,
  clearBillingAttempt,
  getOrCreateBillingAttempt,
  paymentRequestFingerprint,
  replaceBillingAttemptWithNewKey,
  refundRequestFingerprint,
} from "../../api/billingIdempotency";
import { useAppDialogs } from "../common/AppDialogContext";
import PatientBillingDrawer from "./PatientBillingDrawer";

function BillingWorkspace({ staffId, leaveGuardRef }: { staffId: number; leaveGuardRef: ClinicalLeaveGuard }) {
  const { confirm, form, prompt } = useAppDialogs();
  const [queue, setQueue] = useState<CheckoutQueueItem[]>([]);
  const [checkoutSuccess, setCheckoutSuccess] = useState<null | { patientName: string; patientId: number; visitId: number; invoiceNumber: string; total: number; paid: number; outstanding: number }>(null);
  const [searchName, setSearchName] = useState("");
  const [searchPatientId, setSearchPatientId] = useState("");
  const [searchVisitId, setSearchVisitId] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState("");
  const [checkoutStatusFilter, setCheckoutStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [activeTab, setActiveTab] = useState<"invoice" | "payment" | "checkout">("invoice");
  const [services, setServices] = useState<Service[]>([]);
  const [outstanding, setOutstanding] = useState<Invoice[]>([]);
  const [selected, setSelected] = useState<CheckoutQueueItem | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoiceHistoryState, setInvoiceHistoryState] = useState<"loading" | "ready" | "error">("loading");
  const [queueKnown, setQueueKnown] = useState(false);
  const [outstandingKnown, setOutstandingKnown] = useState(false);
  const selectionRequest = useRef(0);
  const [lines, setLines] = useState<{ serviceId: number; quantity: number }[]>([]);
  const [discount, setDiscount] = useState(0);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Payment["method"]>("CASH");
  const [methodLabel, setMethodLabel] = useState("");
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(true);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [paymentAttemptsPending, setPaymentAttemptsPending] = useState<Set<number>>(
    () => new Set(),
  );
  const [refundAttemptsPending, setRefundAttemptsPending] = useState<Set<number>>(
    () => new Set(),
  );
  const busyRef = useRef(false);
  const refundPromptRef = useRef(false);
  const paymentAttemptPromptRef = useRef(false);
  const selectionConfirmPending = useRef(false);
  const skipBeforeUnload = useRef(false);
  const billableServices = services.filter((service) => service.currentPrice !== null);

  const doctors = Array.from(new Set(queue.map((q) => q.assignedDoctorName).filter(Boolean))) as string[];
  const filteredQueue = queue.filter((item) => {
    if (searchName && !item.patientName.toLowerCase().includes(searchName.toLowerCase())) return false;
    if (searchPatientId && !String(item.patientId).includes(searchPatientId)) return false;
    if (searchVisitId && !String(item.patientVisitId).includes(searchVisitId)) return false;
    if (doctorFilter && item.assignedDoctorName !== doctorFilter) return false;
    if (invoiceStatusFilter && (item.invoiceStatus || "NONE") !== invoiceStatusFilter) return false;
    if (checkoutStatusFilter && (item.checkoutStatus || "") !== checkoutStatusFilter) return false;
    return true;
  });
  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedQueue = filteredQueue.slice((safePage - 1) * pageSize, safePage * pageSize);
  const rangeStart = filteredQueue.length ? (safePage - 1) * pageSize + 1 : 0;
  const rangeEnd = Math.min(safePage * pageSize, filteredQueue.length);

  const hasUnsavedEntries = Boolean(lines.length || discount || amount || reference || methodLabel || method !== "CASH");

  useEffect(() => {
    leaveGuardRef.current = async (leavingPage = false) => {
      if (busyRef.current || refundPromptRef.current) return false;
      if (!hasUnsavedEntries) return true;
      const approved = await confirm({
        title: "Discard unsaved billing entries?",
        description: "Leaving checkout will discard the current invoice, payment, and adjustment entries.",
        variant: "warning",
        confirmLabel: "Leave without saving",
        cancelLabel: "Keep working",
      });
      if (approved && leavingPage) skipBeforeUnload.current = true;
      return approved;
    };
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (skipBeforeUnload.current) {
        skipBeforeUnload.current = false;
        return;
      }
      if (!hasUnsavedEntries && !busyRef.current && !refundPromptRef.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => {
      leaveGuardRef.current = null;
      window.removeEventListener("beforeunload", warnBeforeUnload);
    };
  }, [confirm, hasUnsavedEntries, leaveGuardRef]);

  async function reloadQueue() {
    const [queueResult, servicesResult, outstandingResult] = await Promise.allSettled([
      getCheckoutQueue(),
      getServices(),
      getOutstandingInvoices(),
    ]);
    const failures: string[] = [];
    if (queueResult.status === "fulfilled") {
      const q = queueResult.value;
      setQueue(q);
      setQueueKnown(true);
      setSelected((current) =>
        current
          ? q.find((item) => item.patientVisitId === current.patientVisitId) || current
          : null,
      );
    } else {
      setQueueKnown(false);
      failures.push(`Checkout queue: ${queueResult.reason instanceof Error ? queueResult.reason.message : "Could not load checkout queue."}`);
    }
    if (servicesResult.status === "fulfilled") {
      setServices(servicesResult.value);
      setServicesError("");
    } else {
      const message = servicesResult.reason instanceof Error ? servicesResult.reason.message : "Could not load billable services.";
      setServicesError(message);
      failures.push(`Billable services: ${message}`);
    }
    if (outstandingResult.status === "fulfilled") {
      setOutstanding(outstandingResult.value);
      setOutstandingKnown(true);
    } else {
      setOutstandingKnown(false);
      failures.push(`Outstanding invoices: ${outstandingResult.reason instanceof Error ? outstandingResult.reason.message : "Could not load outstanding invoices."}`);
    }
    if (failures.length > 0) throw new Error(failures.join(" "));
  }

  useEffect(() => {
    let alive = true;
    getCheckoutQueue()
      .then((result) => {
        if (alive) { setQueue(result); setQueueKnown(true); }
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : "Could not load checkout queue.");
      })
      .finally(() => alive && setLoading(false));
    getServices()
      .then((result) => {
        if (alive) {
          setServices(result);
          setServicesError("");
        }
      })
      .catch((cause) => {
        if (alive) setServicesError(cause instanceof Error ? cause.message : "Could not load billable services.");
      })
      .finally(() => alive && setServicesLoading(false));
    getOutstandingInvoices()
      .then((result) => {
        if (alive) { setOutstanding(result); setOutstandingKnown(true); }
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : "Could not load outstanding invoices.");
      });
    return () => {
      alive = false;
    };
  }, []);

  async function select(item: CheckoutQueueItem) {
    if (busyRef.current || selectionConfirmPending.current) return;
    if (selected && selected.patientVisitId !== item.patientVisitId
      && hasUnsavedEntries) {
      selectionConfirmPending.current = true;
      try {
        const approved = await confirm({
          title: "Change checkout encounter?",
          description: "Changing encounters will discard the current unsaved billing entries.",
          variant: "warning",
          confirmLabel: "Change encounter",
          cancelLabel: "Stay here",
        });
        if (!approved) return;
      } finally {
        selectionConfirmPending.current = false;
      }
    }
    const request = ++selectionRequest.current;
    if (selected?.patientVisitId !== item.patientVisitId) {
      setLines([]);
      setDiscount(0);
      setAmount("");
      setMethod("CASH");
      setMethodLabel("");
      setReference("");
    }
    setSelected(item);
    if (item.checkoutStatus === "COMPLETE") setActiveTab("checkout");
    else if (item.invoiceStatus === "PAID") setActiveTab("checkout");
    else if (item.invoiceStatus && item.invoiceStatus !== "NONE" && item.invoiceStatus !== "DRAFT") setActiveTab("payment");
    else setActiveTab("invoice");
    setInvoiceHistoryState("loading");
    setInvoice(null);
    setInvoices([]);
    setError("");
    try {
      const list = await getEncounterInvoices(item.patientVisitId);
      if (request !== selectionRequest.current) return;
      setInvoices(list);
      setInvoice(list.find((entry) => entry.status !== "VOID") || null);
      setInvoiceHistoryState("ready");
    } catch (e) {
      if (request !== selectionRequest.current) return;
      setInvoiceHistoryState("error");
      setError(e instanceof Error ? e.message : "Could not load invoice history.");
    }
  }

  async function syncInvoices(visitId: number) {
    const list = await getEncounterInvoices(visitId);
    setInvoices(list);
    setInvoice(list.find((entry) => entry.status !== "VOID") || null);
    await reloadQueue();
  }

  async function act(
    task: () => Promise<unknown>,
    message: string,
    attemptType?: "payment" | "refund",
  ): Promise<boolean> {
    if (!selected || busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await task();
      setSuccess(message);
      await syncInvoices(selected.patientVisitId).catch(() => {
        setInvoiceHistoryState("error");
        setError("Billing action completed. Reload the encounter to verify its current invoices.");
      });
      return true;
    } catch (e) {
      if (e instanceof BillingApiError && e.status === 409) {
        const keyConflict = e.message.toLowerCase().includes("idempotency-key");
        setError(
          keyConflict && attemptType
            ? `${e.message} This ${attemptType} attempt keeps its original key. Retry the same details, or explicitly start a new attempt only if you intend a separate ${attemptType}.`
            : `Billing conflict: ${e.message}`,
        );
      } else {
        setError(e instanceof Error ? e.message : "Billing action failed.");
      }
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function addLine() {
    const service = billableServices[0];
    if (!service) return;
    setLines((current) => [...current, { serviceId: service.id, quantity: 1 }]);
  }

  const preview = lines.reduce((sum, row) => {
    const service = services.find((item) => item.id === row.serviceId);
    if (!service || service.currentPrice === null) return sum;
    const base = Math.round((service.currentPrice * row.quantity + Number.EPSILON) * 100) / 100;
    const tax = Math.round((base * (service.taxRatePercent || 0) / 100 + Number.EPSILON) * 100) / 100;
    return sum + base + tax;
  }, 0);

  async function draft(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    await act(async () => {
      const created = await createInvoice(selected.patientVisitId, lines, discount);
      setInvoice(created);
      setInvoices((current) => [created, ...current]);
      setLines([]);
      setDiscount(0);
    }, "Draft invoice created.");
  }

  async function payment(e: FormEvent) {
    e.preventDefault();
    if (!invoice || busyRef.current) return;

    const request = {
      invoiceId: invoice.id,
      amount: Number(amount),
      method,
      methodLabel,
      paymentReference: reference,
    };
    let fingerprint: string;
    try {
      fingerprint = await paymentRequestFingerprint(request);
    } catch (cause) {
      setError(
        cause instanceof BillingAttemptError
          ? cause.message
          : "Could not fingerprint this payment. No request was sent.",
      );
      return;
    }

    let attempt: ReturnType<typeof getOrCreateBillingAttempt>;
    try {
      attempt = getOrCreateBillingAttempt(staffId, "payment", invoice.id, fingerprint);
    } catch (cause) {
      setPaymentAttemptsPending((current) => new Set(current).add(invoice.id));
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load the saved payment attempt. No request was sent.",
      );
      return;
    }
    setPaymentAttemptsPending((current) => new Set(current).add(invoice.id));

    const finishRequest = beginBillingAttemptRequest(staffId);
    let completed: boolean;
    try {
      completed = await act(
        () =>
          addPayment(
            invoice.id,
            request.amount,
            method,
            methodLabel,
            reference,
            attempt.idempotencyKey,
          ),
        "Payment recorded. No payment gateway was contacted.",
        "payment",
      );
    } finally {
      finishRequest();
    }
    if (completed) {
      try {
        clearBillingAttempt(staffId, "payment", invoice.id);
        setPaymentAttemptsPending((current) => {
          const next = new Set(current);
          next.delete(invoice.id);
          return next;
        });
        setAmount("");
        setMethodLabel("");
        setReference("");
      } catch (cause) {
        setError(
          `Payment was recorded, but its retry key could not be cleared. Retry the same details to retrieve that payment. ${
            cause instanceof Error ? cause.message : ""
          }`,
        );
      }
    }
  }

  async function refund(payment: Payment) {
    if (busyRef.current || refundPromptRef.current) return;
    refundPromptRef.current = true;
    try {
      const already = invoice!.refunds
        .filter((refundEntry) => refundEntry.paymentId === payment.id)
        .reduce((total, refundEntry) => total + refundEntry.amount, 0);
      const refundable = payment.amount - already;
      if (refundable <= 0) return;
      const values = await form({
        title: "Record a refund",
        description: `Enter the reason and amount. The refundable balance is ₹${refundable.toFixed(2)}.`,
        variant: "warning",
        confirmLabel: "Continue to refund",
        fields: [
          { name: "reason", label: "Refund reason", type: "textarea", required: true },
          { name: "amount", label: "Amount (₹)", type: "number", min: 0.01, max: refundable, step: "any", required: true },
        ],
      });
      if (!values) return;
      const { reason, amount: value } = values;
      if (busyRef.current) {
        setError("Another billing action is in progress. Try again when it finishes.");
        return;
      }

      const request = {
        invoiceId: invoice!.id,
        paymentId: payment.id,
        amount: Number(value),
        reason,
        refundReference: "",
      };
      let fingerprint: string;
      try {
        fingerprint = await refundRequestFingerprint(request);
      } catch (cause) {
        setError(
          cause instanceof BillingAttemptError
            ? cause.message
            : "Could not fingerprint this refund. No request was sent.",
        );
        return;
      }

      let attempt: ReturnType<typeof getOrCreateBillingAttempt>;
      try {
        attempt = getOrCreateBillingAttempt(staffId, "refund", payment.id, fingerprint);
      } catch (cause) {
        setRefundAttemptsPending((current) => new Set(current).add(payment.id));
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load the saved refund attempt. No request was sent.",
        );
        return;
      }
      setRefundAttemptsPending((current) => new Set(current).add(payment.id));

      const finishRequest = beginBillingAttemptRequest(staffId);
      let completed: boolean;
      try {
        completed = await act(
          () =>
            refundPayment(
              request.invoiceId,
              request.paymentId,
              request.amount,
              request.reason,
              request.refundReference,
              attempt.idempotencyKey,
            ),
          "Refund recorded.",
          "refund",
        );
      } finally {
        finishRequest();
      }
      if (completed) {
        try {
          clearBillingAttempt(staffId, "refund", payment.id);
          setRefundAttemptsPending((current) => {
            const next = new Set(current);
            next.delete(payment.id);
            return next;
          });
        } catch (cause) {
          setError(
            `Refund was recorded, but its retry key could not be cleared. Retry the same details to retrieve that refund. ${
              cause instanceof Error ? cause.message : ""
            }`,
          );
        }
      }
    } finally {
      refundPromptRef.current = false;
    }
  }

  async function startNewPaymentAttempt(invoiceId: number) {
    if (busyRef.current || paymentAttemptPromptRef.current) return;
    paymentAttemptPromptRef.current = true;
    try {
    if (!await confirm({
      title: "Start a new payment attempt?",
      description: "The previous payment request may already have succeeded. A new key could record an additional payment. Continue only if this is a separate payment.",
      variant: "warning",
      confirmLabel: "Start new attempt",
    })) {
      return;
    }
    if (!invoice || invoice.id !== invoiceId) {
      setError("The selected invoice changed. Reload it before starting a new payment attempt.");
      return;
    }
    const paymentAmount = Number(amount);
    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0 ||
      paymentAmount > invoice.outstandingAmount
    ) {
      setError(`Enter a payment amount greater than zero and no more than ₹${invoice.outstandingAmount.toFixed(2)}.`);
      return;
    }
    if (method === "OTHER" && !methodLabel.trim()) {
      setError("Enter a payment method label before starting a new attempt.");
      return;
    }
    let fingerprint: string;
    try {
      fingerprint = await paymentRequestFingerprint({
        invoiceId,
        amount: paymentAmount,
        method,
        methodLabel,
        paymentReference: reference,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not fingerprint the new payment attempt.");
      return;
    }
    try {
      replaceBillingAttemptWithNewKey(staffId, "payment", invoiceId, fingerprint);
      setPaymentAttemptsPending((current) => new Set(current).add(invoiceId));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The new payment key could not be saved.");
    }
    } finally {
      paymentAttemptPromptRef.current = false;
    }
  }

  async function startNewRefundAttempt(paymentId: number) {
    if (busyRef.current || refundPromptRef.current) return;
    refundPromptRef.current = true;
    try {
    if (!await confirm({
      title: "Start a new refund attempt?",
      description: "The previous refund request may already have succeeded. A new key could record an additional refund. Continue only if this is a separate refund.",
      variant: "warning",
      confirmLabel: "Start new attempt",
    })) {
      return;
    }
    const paymentEntry = invoice?.payments.find((entry) => entry.id === paymentId);
    if (!invoice || !paymentEntry) {
      setError("Could not find the payment for this refund attempt.");
      return;
    }
    const reason = await prompt({
      title: "Refund reason",
      description: "Enter the reason to include with this refund record.",
      variant: "warning",
      field: { name: "reason", label: "Reason", type: "textarea", required: true },
    });
    if (!reason) return;
    const already = invoice.refunds
      .filter((refundEntry) => refundEntry.paymentId === paymentId)
      .reduce((total, refundEntry) => total + refundEntry.amount, 0);
    const refundable = paymentEntry.amount - already;
    if (refundable <= 0) {
      setError("This payment has no refundable balance.");
      return;
    }
    const value = await prompt({
      title: "Refund amount",
      description: `Enter an amount up to ₹${refundable.toFixed(2)}.`,
      variant: "warning",
      field: { name: "amount", label: "Amount (₹)", type: "number", min: 0.01, max: refundable, step: "any", required: true },
    });
    if (!value) return;
    const refundAmount = Number(value);
    if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > refundable) {
      setError(`Enter a refund amount greater than zero and no more than ₹${refundable.toFixed(2)}.`);
      return;
    }
    let fingerprint: string;
    try {
      fingerprint = await refundRequestFingerprint({
        invoiceId: invoice.id,
        paymentId,
        amount: refundAmount,
        reason,
        refundReference: "",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not fingerprint the new refund attempt.");
      return;
    }
    try {
      replaceBillingAttemptWithNewKey(staffId, "refund", paymentId, fingerprint);
      setRefundAttemptsPending((current) => new Set(current).add(paymentId));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The new refund key could not be saved.");
    }
    } finally {
      refundPromptRef.current = false;
    }
  }

  if (loading) {
    return (
      <section className="billing-workspace">
        <p role="status">Loading billing queue…</p>
      </section>
    );
  }

  return (
    <>
    <section className="billing-workspace">
      <div className="billing-heading">
        <div>
          <h2>Billing and checkout</h2>
          <p>
            Record clinic payments and reconcile outstanding balances. Payments are
            recorded manually; this workspace does not contact a payment gateway.
          </p>
        </div>
      </div>
      <div className="billing-kpis">
        <article>
          <span>Encounters awaiting checkout</span>
          <strong>{queueKnown ? queue.length : "Unavailable"}</strong>
        </article>
        <article>
          <span>Outstanding invoices</span>
          <strong>{outstandingKnown ? outstanding.length : "Unavailable"}</strong>
        </article>
        <article>
          <span>Outstanding balance</span>
          <strong>{outstandingKnown ? `₹${outstanding.reduce((total, item) => total + item.outstandingAmount, 0).toFixed(2)}` : "Unavailable"}</strong>
        </article>
      </div>
      {error && (
        <p className="staff-inline-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="billing-success" role="status">
          {success}
        </p>
      )}

      <div className="billing-layout billing-layout--queue">
        <section className="billing-panel billing-queue-panel">
          <header>
            <h3>Checkout review</h3>
            <span>{queue.length}</span>
          </header>
      <div className="billing-filters">
        <input aria-label="Patient name" placeholder="Patient name" value={searchName} onChange={(e) => { setSearchName(e.target.value); setPage(1); }} />
        <input aria-label="Patient ID" placeholder="Patient ID" value={searchPatientId} onChange={(e) => { setSearchPatientId(e.target.value); setPage(1); }} />
        <input aria-label="Visit ID" placeholder="Visit ID" value={searchVisitId} onChange={(e) => { setSearchVisitId(e.target.value); setPage(1); }} />
        <select aria-label="Doctor" value={doctorFilter} onChange={(e) => { setDoctorFilter(e.target.value); setPage(1); }}>
          <option value="">All doctors</option>
          {doctors.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select aria-label="Invoice status" value={invoiceStatusFilter} onChange={(e) => { setInvoiceStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All invoice statuses</option>
          <option value="NONE">No invoice</option>
          <option value="DRAFT">Draft</option>
          <option value="ISSUED">Issued</option>
          <option value="PARTIALLY_PAID">Partially paid</option>
          <option value="PAID">Paid</option>
        </select>
        <select aria-label="Checkout status" value={checkoutStatusFilter} onChange={(e) => { setCheckoutStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All checkout statuses</option>
          <option value="PENDING">Pending</option>
          <option value="COMPLETE">Complete</option>
        </select>
        <button type="button" onClick={() => { setSearchName(""); setSearchPatientId(""); setSearchVisitId(""); setDoctorFilter(""); setInvoiceStatusFilter(""); setCheckoutStatusFilter(""); setPage(1); }}>Clear filters</button>
        <button type="button" onClick={() => void reloadQueue().catch((c) => setError(c instanceof Error ? c.message : "Could not refresh."))}>Refresh</button>
      </div>
      {!queueKnown ? (
        <p className="billing-muted">The checkout queue could not be verified. Refresh to try again.</p>
      ) : filteredQueue.length === 0 ? (
        <p className="billing-muted">No matching records.</p>
      ) : (
        <>
          <div className="table-wrapper billing-table-wrap">
          <table className="records-table" aria-label="Billing queue">
            <thead>
              <tr>
                <th>Patient</th><th>Patient ID</th><th>Visit ID</th><th>Doctor</th><th>Invoice status</th><th>Outstanding</th><th>Checkout status</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedQueue.map((item) => (
                <tr key={item.patientVisitId}>
                  <td>{item.patientName}</td>
                  <td>{item.patientId}</td>
                  <td>{item.patientVisitId}</td>
                  <td>{item.assignedDoctorName || "—"}</td>
                  <td><span className={`billing-status ${(item.invoiceStatus || "none").toLowerCase()}`}>{item.invoiceStatus?.replaceAll("_", " ") || "No invoice"}</span></td>
                  <td className="billing-currency">{item.invoiceId != null && Number.isFinite(item.outstandingBalance) ? `₹${item.outstandingBalance.toFixed(2)}` : "—"}</td>
                  <td><span className={`billing-status ${(item.checkoutStatus || "unknown").toLowerCase()}`}>{item.checkoutStatus || "—"}</span></td>
                  <td>
                    <button className="billing-row-action" type="button" disabled={busy} onClick={() => void select(item)}>Open</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <div className="billing-pagination">
            <button type="button" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))}>Previous</button>
            <span>Page {safePage} of {totalPages}</span>
            <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))}>Next</button>
            <select aria-label="Rows per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
              {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <span>{rangeStart}-{rangeEnd} of {filteredQueue.length}</span>
          </div>
        </>
      )}
        </section>

        <PatientBillingDrawer
          open={!!selected && !checkoutSuccess}
          title={selected?.patientName || "Billing"}
          subtitle={selected ? `Patient #${selected.patientId} · Visit #${selected.patientVisitId} · ${selected.assignedDoctorName || "Doctor not recorded"}` : ""}
          onClose={() => {
            if (busyRef.current || refundPromptRef.current || paymentAttemptPromptRef.current || selectionConfirmPending.current) return;
            if (hasUnsavedEntries && !window.confirm("Discard unsaved billing entries?")) return;
            selectionRequest.current += 1;
            setSelected(null);
            setLines([]);
            setDiscount(0);
            setAmount("");
            setMethod("CASH");
            setMethodLabel("");
            setReference("");
            setInvoice(null);
            setInvoices([]);
          }}
        >
        <div className="billing-drawer-summary">
          <div><span>Invoice total</span><strong>{selected?.invoiceId != null && Number.isFinite(selected.invoiceTotal) ? `₹${selected.invoiceTotal.toFixed(2)}` : "—"}</strong></div>
          <div><span>Paid (net)</span><strong>{selected?.invoiceId != null && Number.isFinite(selected.amountPaid) ? `₹${selected.amountPaid.toFixed(2)}` : "—"}</strong></div>
          <div><span>Outstanding</span><strong>{selected?.invoiceId != null && Number.isFinite(selected.outstandingBalance) ? `₹${selected.outstandingBalance.toFixed(2)}` : "—"}</strong></div>
        </div>
        <nav className="billing-drawer-tabs" aria-label="Billing stages">
          {(["invoice", "payment", "checkout"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={activeTab === t} onClick={() => setActiveTab(t)}>
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </nav>
        {error && <p className="staff-inline-error" role="alert">{error}</p>}
        {success && <p className="billing-success" role="status">{success}</p>}
        <section className="billing-panel">
          {!selected ? (
            <p className="billing-muted">
              Select an encounter to review its invoice and payments.
            </p>
          ) : invoiceHistoryState === "loading" ? (
            <p role="status">Loading invoice history for the selected encounter…</p>
          ) : invoiceHistoryState === "error" ? (
            <button type="button" onClick={() => void select(selected)}>Reload invoice history</button>
          ) : (
            <>
              <header>
                <div>
                  <span className="staff-eyebrow">
                    PATIENT #{selected.patientId} · VISIT #{selected.patientVisitId}
                  </span>
                  <h3>{selected.patientName}</h3>
                </div>
                <span className="billing-status">{selected.checkoutStatus}</span>
              </header>

              {!invoice && activeTab !== "invoice" && <p className="billing-muted">Create and issue an invoice in the Invoice stage first.</p>}
              {!invoice ? (
                <form hidden={activeTab !== "invoice"}
                  className="billing-form"
                  onSubmit={(event) => void draft(event)}
                >
                  <h4>Create invoice draft</h4>
                  {servicesLoading && (
                    <p className="billing-muted" role="status">
                      Loading billable services…
                    </p>
                  )}
                  {servicesError && (
                    <p className="staff-inline-error" role="alert">
                      Could not load billable services: {servicesError}
                    </p>
                  )}
                  {!servicesLoading && !servicesError && billableServices.length === 0 && (
                    <p className="billing-muted" role="status">
                      No active billable services with a configured price are available. Ask an Admin to activate a service and set its price.
                    </p>
                  )}
                  {lines.map((line, index) => (
                    <div className="billing-line-editor" key={index}>
                      <select
                        aria-label="Billable service"
                        required
                        value={line.serviceId}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((item, currentIndex) =>
                              currentIndex === index
                                ? { ...item, serviceId: Number(event.target.value) }
                                : item,
                            ),
                          )
                        }
                      >
                        {services.map((service) => (
                          <option
                            key={service.id}
                            value={service.id}
                            disabled={service.currentPrice === null}
                          >
                            {service.name} ·{" "}
                            {service.currentPrice === null
                              ? "Price not set"
                              : `₹${service.currentPrice} + ${service.taxRatePercent || 0}%`}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Quantity"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={line.quantity}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((item, currentIndex) =>
                              currentIndex === index
                                ? { ...item, quantity: Number(event.target.value) }
                                : item,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setLines((current) =>
                            current.filter((_, currentIndex) => currentIndex !== index),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="billing-secondary"
                    onClick={addLine}
                    disabled={servicesLoading || billableServices.length === 0}
                  >
                    Add line item
                  </button>
                  <label>
                    Discount amount
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={discount}
                      onChange={(event) => setDiscount(Number(event.target.value))}
                    />
                    <small>Any discount requires Admin approval before invoice issue.</small>
                  </label>
                  <div className="billing-total">
                    Preview total{" "}
                    <strong>₹{Math.max(0, Math.round((preview - discount + Number.EPSILON) * 100) / 100).toFixed(2)}</strong>
                  </div>
                  <button type="submit" disabled={busy || lines.length === 0}>
                    Save invoice draft
                  </button>
                </form>
              ) : (
                <>
                  <div className="billing-invoice receipt-print" hidden={activeTab !== "invoice"}>
                    <div className="billing-invoice-title">
                      <div>
                        <small>INVOICE</small>
                        <strong>{invoice.invoiceNumber}</strong>
                      </div>
                      <span className={`billing-status ${invoice.status.toLowerCase()}`}>
                        {invoice.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p>
                      {invoice.patientName} · Visit #{invoice.patientVisitId} ·{" "}
                      {new Date(invoice.invoiceDate).toLocaleString()}
                    </p>
                    <div className="billing-invoice-lines">
                      {invoice.lines.map((line) => (
                        <div key={line.id}>
                          <span>
                            {line.serviceName} · {line.quantity} × ₹{line.unitPrice.toFixed(2)}
                            {line.taxRatePercent
                              ? ` + ${line.taxRatePercent}% tax`
                              : ""}
                          </span>
                          <strong>₹{line.lineTotal.toFixed(2)}</strong>
                        </div>
                      ))}
                    </div>
                    <dl>
                      <div>
                        <dt>Subtotal</dt>
                        <dd>₹{invoice.subtotal.toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>Discount · {invoice.discountStatus}</dt>
                        <dd>- ₹{invoice.discountAmount.toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>Tax</dt>
                        <dd>₹{invoice.taxAmount.toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>Total</dt>
                        <dd>₹{invoice.total.toFixed(2)}</dd>
                      </div>
                      <div>
                        <dt>Paid</dt>
                        <dd>₹{invoice.paidAmount.toFixed(2)}</dd>
                      </div>
                      <div className="outstanding">
                        <dt>Outstanding</dt>
                        <dd>₹{invoice.outstandingAmount.toFixed(2)}</dd>
                      </div>
                    </dl>
                    <div className="billing-ui-controls">
                      {invoice.status === "DRAFT" && (
                        <>
                          <button
                            type="button"
                            disabled={
                              busy ||
                              invoice.discountStatus === "PENDING" ||
                              invoice.discountStatus === "REJECTED"
                            }
                            onClick={() =>
                              void act(
                                () => issueInvoice(invoice.id),
                                "Invoice issued.",
                              )
                            }
                          >
                            Issue invoice
                          </button>
                          <button
                            type="button"
                            className="billing-secondary"
                            disabled={busy}
                            onClick={() =>
                              void act(() => voidInvoice(invoice.id), "Draft invoice voided.")
                            }
                          >
                            Void draft
                          </button>
                        </>
                      )}
                      {invoice.status !== "DRAFT" && invoice.status !== "VOID" && (
                        <>
                          <button
                            type="button"
                            className="billing-secondary"
                            onClick={() => window.print()}
                          >
                            Print receipt
                          </button>
                          <button
                            type="button"
                            className="billing-secondary"
                            disabled={busy || invoice.outstandingAmount <= 0}
                            onClick={() => void form({
                              title: "Record invoice adjustment",
                              description: "Enter the adjustment amount (positive or negative) and the reason.",
                              variant: "warning",
                              fields: [
                                { name: "amount", label: "Adjustment amount (₹)", type: "number", step: "any", required: true },
                                { name: "reason", label: "Reason", type: "textarea", required: true },
                              ],
                            }, (values) => act(
                              () => addAdjustment(invoice.id, Number(values.amount), values.reason),
                              "Invoice adjustment recorded.",
                            ))}
                          >
                            Adjustment
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="billing-tab-content" hidden={activeTab !== "payment"}>
                  {invoice.status === "DRAFT" && <p className="billing-muted">Issue the invoice before collecting payment.</p>}
                  {invoice.payments.map((paymentEntry) => (
                    <article
                      className="billing-payment billing-receipt-print"
                      key={paymentEntry.id}
                    >
                      <div>
                        <strong>Receipt {paymentEntry.receiptNumber}</strong>
                        <small>
                          {paymentEntry.method === "OTHER"
                            ? paymentEntry.methodLabel || "Other"
                            : paymentEntry.method}{" "}
                          · {paymentEntry.reference || "No reference"} ·{" "}
                          {new Date(paymentEntry.paidAt).toLocaleString()}
                        </small>
                      </div>
                      <b>₹{paymentEntry.amount.toFixed(2)}</b>
                      <button
                        type="button"
                        className="billing-secondary"
                        onClick={() => window.print()}
                      >
                        Print receipt
                      </button>
                      <button
                        type="button"
                        className="billing-secondary"
                        disabled={busy}
                        onClick={() => void refund(paymentEntry)}
                      >
                        Refund
                      </button>
                      {refundAttemptsPending.has(paymentEntry.id) && (
                        <>
                          <small>
                            Retry the same details to reuse this key. The previous request
                            may already have succeeded; a new attempt can record another
                            refund.
                          </small>
                          <button
                            type="button"
                            className="billing-secondary"
                            disabled={busy}
                            onClick={() => startNewRefundAttempt(paymentEntry.id)}
                          >
                            Start new refund attempt
                          </button>
                        </>
                      )}
                    </article>
                  ))}
                  {invoice.refunds.map((refundEntry) => (
                    <article
                      className="billing-payment billing-ledger-entry"
                      key={`refund-${refundEntry.id}`}
                    >
                      <div>
                        <strong>Refund #{refundEntry.id}</strong>
                        <small>
                          {refundEntry.reason} ·{" "}
                          {new Date(refundEntry.refundedAt).toLocaleString()} · Staff #
                          {refundEntry.refundedByStaffId}
                        </small>
                      </div>
                      <b>- ₹{refundEntry.amount.toFixed(2)}</b>
                    </article>
                  ))}
                  {invoice.adjustments.map((adjustment) => (
                    <article
                      className="billing-payment billing-ledger-entry"
                      key={`adjustment-${adjustment.id}`}
                    >
                      <div>
                        <strong>Adjustment #{adjustment.id}</strong>
                        <small>
                          {adjustment.reason} ·{" "}
                          {new Date(adjustment.createdAt).toLocaleString()} · Staff #
                          {adjustment.createdByStaffId}
                        </small>
                      </div>
                      <b>
                        {adjustment.amount < 0 ? "-" : "+"} ₹
                        {Math.abs(adjustment.amount).toFixed(2)}
                      </b>
                    </article>
                  ))}
                  {["ISSUED", "PARTIALLY_PAID"].includes(invoice.status) && (
                    <form
                      className="billing-payment-form"
                      onSubmit={(event) => void payment(event)}
                    >
                      <h4>Collect payment</h4>
                      <label>
                        Amount
                        <input
                          type="number"
                          required
                          min="0.01"
                          max={invoice.outstandingAmount}
                          step="0.01"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                        />
                        <small>Balance due: ₹{invoice.outstandingAmount.toFixed(2)}</small>
                      </label>
                      <label>
                        Method
                        <select
                          value={method}
                          onChange={(event) =>
                            setMethod(event.target.value as Payment["method"])
                          }
                        >
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="CARD">Card</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </label>
                      <label>
                        Payment reference (optional)
                        <input
                          maxLength={180}
                          value={reference}
                          onChange={(event) => setReference(event.target.value)}
                        />
                      </label>
                      {method === "OTHER" && (
                        <label>
                          Other payment method
                          <input
                            maxLength={80}
                            required
                            value={methodLabel}
                            onChange={(event) => setMethodLabel(event.target.value)}
                          />
                        </label>
                      )}
                      <button type="submit" disabled={busy}>
                        Record payment
                      </button>
                      {paymentAttemptsPending.has(invoice.id) && (
                        <>
                          <small>
                            Retry unchanged details to reuse this key. The previous request
                            may already have succeeded; a new attempt can record another
                            payment.
                          </small>
                          <button
                            type="button"
                            className="billing-secondary"
                            disabled={busy}
                            onClick={() => startNewPaymentAttempt(invoice.id)}
                          >
                            Start new payment attempt
                          </button>
                        </>
                      )}
                    </form>
                  )}
                  </div>
                  <div className="billing-tab-content" hidden={activeTab !== "checkout"}>
                  {invoice.status === "PAID" && selected.checkoutStatus !== "COMPLETE" && (
                    <button
                      type="button"
                      disabled={busy || !selected.checkoutReady}
                      title={
                        !selected.checkoutReady
                          ? selected.checkoutBlockers.join(" ")
                          : undefined
                      }
                      onClick={() => void confirm({
                        title: "Complete checkout for this encounter?",
                        description: "This marks the encounter checkout as complete after confirming the payment and invoice are settled.",
                        variant: "confirmation",
                        details: [
                          { label: "Patient", value: selected.patientName },
                          { label: "Visit ID", value: `#${selected.patientVisitId}` },
                          { label: "Invoice", value: invoice.invoiceNumber },
                        ],
                        confirmLabel: "Complete checkout",
                        busyLabel: "Completing checkout…",
                      }, async () => {
                        const ok = await act(async () => {
                          await completeCheckout(invoice.id);
                          setSelected((current) => current ? { ...current, checkoutStatus: "COMPLETE" } : current);
                        }, "Checkout completed.");
                        if (ok) {
                          setCheckoutSuccess({
                            patientName: selected.patientName,
                            patientId: selected.patientId,
                            visitId: selected.patientVisitId,
                            invoiceNumber: invoice.invoiceNumber,
                            total: invoice.total,
                            paid: invoice.paidAmount,
                            outstanding: invoice.outstandingAmount,
                          });
                        }
                      })}
                    >
                      Complete checkout
                    </button>
                  )}
                  </div>
                </>
              )}
            </>
          )}
        </section>

      {selected && invoiceHistoryState === "ready" && (
        <section className="billing-panel billing-checkout-review" hidden={activeTab !== "checkout"}>
          <header>
            <div>
              <span className="staff-eyebrow">CHECKOUT VALIDATION</span>
              <h3>
                {selected.patientName} · Visit #{selected.patientVisitId}
              </h3>
              <p>
                {selected.assignedDoctorName || "Doctor not recorded"} ·{" "}
                {selected.consultationStatus || "Consultation status unavailable"} · Invoice{" "}
                {selected.invoiceStatus || "not created"}
              </p>
            </div>
          </header>
          <dl className="billing-checkout-summary">
            <div>
              <dt>Invoice total</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.invoiceTotal) ? `₹${selected.invoiceTotal.toFixed(2)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Paid (net)</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.amountPaid) ? `₹${selected.amountPaid.toFixed(2)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Refunds</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.refundedAmount) ? `₹${selected.refundedAmount.toFixed(2)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Adjustments</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.adjustmentAmount) ? `₹${selected.adjustmentAmount.toFixed(2)}` : "Unavailable"}</dd>
            </div>
            <div className="outstanding">
              <dt>Outstanding</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.outstandingBalance) ? `₹${selected.outstandingBalance.toFixed(2)}` : "Unavailable"}</dd>
            </div>
          </dl>
          {!selected.checkoutReady && (
            <div className="billing-checkout-blockers" role="status">
              <strong>Checkout cannot be completed yet</strong>
              <ul>
                {selected.checkoutBlockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {invoiceHistoryState === "ready" && invoices.length > 1 && (
        <section className="billing-panel" hidden={activeTab !== "invoice"}>
          <h3>Invoice history</h3>
          {invoices.map((historyInvoice) => (
            <button
              type="button"
              className="billing-history-row"
              key={historyInvoice.id}
              disabled={busy}
              aria-pressed={invoice?.id === historyInvoice.id}
              onClick={() => setInvoice(historyInvoice)}
            >
              {historyInvoice.invoiceNumber} · {historyInvoice.status} · ₹
              {historyInvoice.total.toFixed(2)}
            </button>
          ))}
        </section>
      )}
        </PatientBillingDrawer>
      </div>
    </section>
      {checkoutSuccess && (
        <div className="success-modal-overlay billing-success-overlay">
          <section className="success-modal" role="dialog" aria-modal="true" aria-labelledby="success-modal-title">
            <h2 id="success-modal-title">Checkout completed successfully!</h2>
            <p className="success-modal-description">The patient's OPD visit and billing process are complete.</p>
            <div className="success-patient-card">
              <div><span>Patient</span><strong>{checkoutSuccess.patientName}</strong></div>
              <div><span>Patient ID</span><strong>{checkoutSuccess.patientId}</strong></div>
              <div><span>Visit ID</span><strong>{checkoutSuccess.visitId}</strong></div>
              <div><span>Invoice</span><strong>{checkoutSuccess.invoiceNumber}</strong></div>
              <div><span>Total</span><strong>₹{checkoutSuccess.total.toFixed(2)}</strong></div>
              <div><span>Paid</span><strong>₹{checkoutSuccess.paid.toFixed(2)}</strong></div>
              <div><span>Outstanding</span><strong>₹{checkoutSuccess.outstanding.toFixed(2)}</strong></div>
              <div><span>Status</span><strong>COMPLETE</strong></div>
            </div>
            <div className="success-modal-actions">
              <button type="button" onClick={() => {
                setCheckoutSuccess(null);
                setSelected(null);
                void reloadQueue().then(() => {
                  setPage((p) => Math.min(p, Math.max(1, Math.ceil(filteredQueue.length / pageSize))));
                }).catch(() => {});
              }}>Back to Billing Queue</button>
            </div>
          </section>
        </div>
      )}
  </> );
}

export default BillingWorkspace;
