import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import "./BillingSignature.css";
import BillingReceipt from "./BillingReceipt";
import { money } from "./billingMoney";
import { checkoutPresentation } from "./checkoutPresentation";

function verifiedVisit(visit: CheckoutQueueItem, rows: CheckoutQueueItem[], list: Invoice[]) {
  const active = list.filter(entry => entry.status !== "VOID");
  const bill = active[0];
  if (active.length > 1 || list.some(entry => entry.patientVisitId !== visit.patientVisitId || entry.patientId !== visit.patientId)) {
    throw new Error("Invoice history could not be verified for this visit.");
  }
  if (!rows.length && bill?.checkoutStatus === "COMPLETE" && bill.status === "PAID" && bill.outstandingAmount === 0) {
    return { ...visit, checkoutStatus: bill.checkoutStatus, invoiceId: bill.id, invoiceStatus: bill.status,
      checkoutReady: false, checkoutBlockers: [] };
  }
  const row = rows[0];
  if (rows.length !== 1 || row.patientId !== visit.patientId || row.consultationStatus !== "SIGNED" ||
      row.checkoutStatus !== "PENDING" || (bill?.id ?? null) !== (row.invoiceId ?? null) ||
      (bill && (bill.checkoutStatus !== row.checkoutStatus || bill.status !== row.invoiceStatus ||
        bill.outstandingAmount !== row.outstandingBalance))) {
    throw new Error("Billing status changed. Reload the encounter before continuing.");
  }
  return row;
}

function BillingWorkspace({ staffId, leaveGuardRef, targetVisitId, onReturnToOverview }: { staffId: number; leaveGuardRef: ClinicalLeaveGuard; targetVisitId?: number; onReturnToOverview?: () => void }) {
  const { confirm, form, prompt } = useAppDialogs();
  const [queueRows, setQueue] = useState<CheckoutQueueItem[]>([]);
  const shownNotice = useRef<Invoice | null>(null);
  const completionPendingRef = useRef(false);
  const [checkoutProcessing, setCheckoutProcessing] = useState(false);
  const [completedNotice, setCompletedNotice] = useState<{ visit: CheckoutQueueItem; bill: Invoice } | null>(null);
  const [lastReceipt, setLastReceipt] = useState<CheckoutQueueItem | null>(null);

  const [searchName, setSearchName] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [services, setServices] = useState<Service[]>([]);
  const [outstanding, setOutstanding] = useState<Invoice[]>([]);
  const [selected, setSelected] = useState<CheckoutQueueItem | null>(null);
  const queue = useMemo(() => queueRows.filter(row => row.checkoutStatus === "PENDING" &&
    !(selected?.checkoutStatus === "COMPLETE" && selected.patientVisitId === row.patientVisitId)), [queueRows, selected]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoiceHistoryState, setInvoiceHistoryState] = useState<"loading" | "ready" | "error">("loading");
  const [queueKnown, setQueueKnown] = useState(false);
  const [outstandingKnown, setOutstandingKnown] = useState(false);
  const selectionRequest = useRef(0);
  const targetHandled = useRef(false);
  const [targetNotice, setTargetNotice] = useState("");
  const [lines, setLines] = useState<{ serviceId: number; quantity: number }[]>([]);
  const [discount, setDiscount] = useState(0);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<Payment["method"]>("CASH");
  const [methodChosen, setMethodChosen] = useState(false);
  const [methodLabel, setMethodLabel] = useState("");
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(true);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState("");
  const [busy, setBusy] = useState(false);
  const checkoutView = checkoutPresentation(checkoutProcessing, busy, completedNotice !== null);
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
  const billableServices = services.filter((service) => service.active && service.currentPrice !== null);
  const consultationServices = billableServices.filter(service => service.category === "CONSULTATION");
  const additionalServices = billableServices.filter(service => service.category !== "CONSULTATION");
  const invalidQuantities = lines.some(row => !Number.isSafeInteger(row.quantity) || row.quantity < 1 || row.quantity > 999999 ||
    (consultationServices.some(service => service.id === row.serviceId) && row.quantity !== 1)) ||
    lines.filter(row => consultationServices.some(service => service.id === row.serviceId)).length > 1;
  const invalidDiscount = !Number.isSafeInteger(discount) || discount < 0;

  function billingStage(item: CheckoutQueueItem) {
    if (item.checkoutStatus === "COMPLETE") return "Completed";
    if (item.checkoutStatus !== "PENDING") return "Verify status";
    if (item.invoiceStatus === "PAID") return item.checkoutReady ? "Ready for checkout" : "Checkout blocked";
    if (item.invoiceStatus === "PARTIALLY_PAID") return "Balance due";
    if (item.invoiceStatus === "ISSUED") return "Awaiting payment";
    if (item.invoiceStatus === "DRAFT") return "Bill under review";
    return "Pending billing";
  }

  const doctors = Array.from(new Set(queue.map((q) => q.assignedDoctorName).filter(Boolean))) as string[];
  const filteredQueue = queue.filter((item) => {
    const query = searchName.trim().toLowerCase();
    if (query && ![item.patientName.toLowerCase(), String(item.patientId), String(item.patientVisitId)].some(value => value.includes(query))) return false;
    if (doctorFilter && item.assignedDoctorName !== doctorFilter) return false;
    const stage = billingStage(item);
    if (stageFilter === "billing" && !["Pending billing", "Bill under review"].includes(stage)) return false;
    if (stageFilter === "payment" && !["Awaiting payment", "Balance due"].includes(stage)) return false;
    if (stageFilter === "checkout" && !["Ready for checkout", "Checkout blocked"].includes(stage)) return false;
    return true;
  });
  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedQueue = filteredQueue.slice((safePage - 1) * pageSize, safePage * pageSize);
  const rangeStart = filteredQueue.length ? (safePage - 1) * pageSize + 1 : 0;
  const rangeEnd = Math.min(safePage * pageSize, filteredQueue.length);

  const hasUnsavedEntries = Boolean(lines.length || discount || amount || reference || methodLabel || methodChosen);

  useEffect(() => {
    leaveGuardRef.current = async (leavingPage = false) => {
      if (busyRef.current || completionPendingRef.current || refundPromptRef.current || paymentAttemptPromptRef.current) return false;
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
    if (queueResult.status !== "fulfilled") throw new Error("Checkout queue unavailable.");
    return queueResult.value;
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
    if (busyRef.current || completionPendingRef.current || selectionConfirmPending.current || paymentAttemptPromptRef.current || refundPromptRef.current) return;
    targetHandled.current = true;
    setTargetNotice("");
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
      setAmount(null);
      setMethod("CASH"); setMethodChosen(false);
      setMethodLabel("");
      setReference("");
    }
    setSuccess("");

    setSelected({ ...item, checkoutStatus: null });
    setInvoiceHistoryState("loading");
    setInvoice(null);
    setInvoices([]);
    setError("");
    try {
      const [list, freshQueue] = await Promise.all([getEncounterInvoices(item.patientVisitId), getCheckoutQueue()]);
      if (request !== selectionRequest.current) return;
      const fresh = freshQueue.filter(row => row.patientVisitId === item.patientVisitId);
      setQueue(freshQueue);
      setQueueKnown(true);
      const verified = verifiedVisit(item, fresh, list);
      setSelected(verified);
      if (verified.checkoutStatus === "COMPLETE") setLastReceipt(verified);
      setInvoices(list);
      setInvoice(list.find((entry) => entry.status !== "VOID") || null);
      setInvoiceHistoryState("ready");
    } catch (e) {
      if (request !== selectionRequest.current) return;
      setInvoiceHistoryState("error");
      setError(e instanceof Error ? e.message : "Could not load invoice history.");
    }
  }

  // A card action supplies one encounter. Never substitute another queue row.
  useEffect(() => {
    if (targetVisitId === undefined || targetHandled.current || loading || !queueKnown) return;
    const timer = window.setTimeout(() => {
      if (targetHandled.current || selected || busyRef.current || selectionConfirmPending.current) return;
      targetHandled.current = true;
      const matches = queue.filter(item => item.patientVisitId === targetVisitId);
      if (matches.length !== 1 || matches[0].consultationStatus !== "SIGNED" || matches[0].checkoutStatus !== "PENDING") {
        setTargetNotice(`Visit #${targetVisitId} is no longer available for checkout. Review the current queue.`);
        return;
      }
      void select(matches[0]);
    }, 0);
    return () => window.clearTimeout(timer);
    // One attempt per mounted navigation target; manual selection/closing must not reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetVisitId, loading, queueKnown, queue, selected]);

  async function reloadSelectedBilling() {
    if (!selected || busyRef.current) return;
    const visitId = selected.patientVisitId;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const rows = await reloadQueue();
      const matches = rows.filter(row => row.patientVisitId === visitId);
      const list = await getEncounterInvoices(visitId);
      const verified = verifiedVisit(selected, matches, list);
      setSelected(verified);
      if (verified.checkoutStatus === "COMPLETE") setLastReceipt(verified);
      setInvoices(list);
      setInvoice(list.find(entry => entry.status !== "VOID") || null);
      setInvoiceHistoryState("ready");
    } catch (cause) {
      setInvoiceHistoryState("error");
      setError(cause instanceof Error ? cause.message : "Could not verify billing status.");
    } finally { busyRef.current = false; setBusy(false); }
  }

  async function syncInvoices(visit: CheckoutQueueItem) {
    const list = await getEncounterInvoices(visit.patientVisitId);
    const rows = (await reloadQueue()).filter(row => row.patientVisitId === visit.patientVisitId);
    setSelected(verifiedVisit(visit, rows, list));
    setInvoices(list);
    setInvoice(list.find(entry => entry.status !== "VOID") ?? null);
  }

  async function finishCheckout(visit: CheckoutQueueItem, bill: Invoice) {
    const rows = (await getCheckoutQueue()).filter(row => row.patientVisitId === visit.patientVisitId);
    const current = verifiedVisit(visit, rows, [bill]);
    if (!current.checkoutReady || bill.status !== "PAID" || bill.outstandingAmount !== 0) {
      throw new Error("Checkout readiness changed. Reload billing status.");
    }
    const result = await completeCheckout(bill.id);
    const completed = verifiedVisit(visit, [], [result]);
    if (result.id !== bill.id || completed.checkoutStatus !== "COMPLETE") throw new Error("Checkout could not be verified.");
    setInvoice(result);
    setSelected(completed);
    setLastReceipt(completed);
    setQueue(previous => previous.filter(row => row.patientVisitId !== visit.patientVisitId));
    completionPendingRef.current = true;
    setCompletedNotice({ visit: completed, bill: result });
  }

  const resetDrawer = useCallback(() => {
            selectionRequest.current += 1;
            setSelected(null);
            setSuccess("");
            setError("");
            setLines([]);
            setDiscount(0);
            setAmount(null);
            setMethod("CASH"); setMethodChosen(false);
            setMethodLabel("");
            setReference("");
            setInvoice(null);
            setInvoices([]);
            if (selected?.patientVisitId === targetVisitId) onReturnToOverview?.();
  }, [onReturnToOverview, selected?.patientVisitId, targetVisitId]);

  useEffect(() => {
    if (busy || !completedNotice || shownNotice.current === completedNotice.bill) return;
    shownNotice.current = completedNotice.bill;
    const { visit, bill } = completedNotice;
    // Keep the drawer in its stable checkout view until the success dialog is answered.
    const noPayment = bill.payments.length === 0;
    void confirm({
      className: "billing-final-success",
      eyebrow: noPayment ? "VISIT COMPLETED" : "PAYMENT SUCCESSFUL",
      variant: "success", title: "Checkout complete",
      description: noPayment ? "The visit is closed. No payment was recorded." : "Payment recorded and patient visit closed.",
      details: [
        { label: "Patient / visit", value: `${visit.patientName} · #${visit.patientVisitId}` },
        { label: "Amount paid", value: money(bill.paidAmount) },
        { label: "Outstanding balance", value: money(bill.outstandingAmount) },
      ],
      cancelLabel: "Done", confirmLabel: "View receipt",
    }).then(view => {
      if (!view) resetDrawer();
      completionPendingRef.current = false;
      setCompletedNotice(null);
    });
  }, [busy, completedNotice, confirm, resetDrawer]);

  async function act(
    task: () => Promise<unknown>,
    message: string,
    attemptType?: "payment" | "refund",
    presentation?: "checkout",
  ): Promise<boolean> {
    if (!selected || busyRef.current || completionPendingRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setCheckoutProcessing(presentation === "checkout");
    setError("");
    setSuccess("");
    try {
      await task();
      setSuccess(message);
      await syncInvoices(selected).catch(() => {
        setInvoiceHistoryState("error");
        setSuccess("");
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
      setInvoiceHistoryState("error");
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
      setCheckoutProcessing(false);
    }
  }

  function chooseConsultation(serviceId: number) {
    setLines(current => [...current.filter(row => !consultationServices.some(service => service.id === row.serviceId)), ...(serviceId ? [{serviceId, quantity: 1}] : [])]);
  }
  function toggleService(serviceId: number, checked: boolean) {
    setLines(current => checked ? [...current.filter(row => row.serviceId !== serviceId), {serviceId, quantity: 1}] : current.filter(row => row.serviceId !== serviceId));
  }
  function serviceTotal(service: Service, quantity = 1) {
    const base = Math.round(((service.currentPrice ?? 0) * quantity + Number.EPSILON) * 100);
    return (base + Math.round(base * (service.taxRatePercent ?? 0) / 100)) / 100;
  }

  const items = lines.map(row => {
    const service = billableServices.find(item => item.id === row.serviceId);
    return { ...row, name: service?.name, total: service ? serviceTotal(service, row.quantity) : 0 };
  });
  const preview = items.reduce((sum, item) => sum + Math.round(item.total * 100), 0) / 100;

  async function confirmBilling(options: Parameters<typeof confirm>[0]) {
    if (busyRef.current || paymentAttemptPromptRef.current) return false;
    paymentAttemptPromptRef.current = true;
    try { return await confirm(options); }
    finally { paymentAttemptPromptRef.current = false; }
  }

  async function draft(e: FormEvent) {
    e.preventDefault();
    if (!selected || busyRef.current || !queueKnown || servicesLoading || servicesError || invoiceHistoryState !== "ready" || invoice) return;
    if (selected.checkoutStatus !== "PENDING" || selected.consultationStatus !== "SIGNED" || new Set(lines.map(row => row.serviceId)).size !== lines.length || !lines.length || invalidDiscount || invalidQuantities || lines.some(row => !billableServices.some(service => service.id === row.serviceId))) return;
    const visitId = selected.patientVisitId;
    const expected = Math.round((preview - discount + Number.EPSILON) * 100) / 100;
    const currentVisit = selected;
    const combined = discount === 0 && expected > 0;
    const zeroCharge = discount === 0 && expected === 0;
    if (discount > preview || (combined && !methodChosen) || (combined && method === "OTHER" && !methodLabel.trim())) return;
    if (!await confirmBilling({ title: combined ? "Confirm payment & checkout?" : zeroCharge ? "Confirm no-charge checkout?" : "Request discount approval", description: combined ? "Confirm that you have received the displayed amount. If the server price changes, payment will not be recorded." : zeroCharge ? "Close this visit with the selected zero-priced services. No payment will be recorded." : "Save the bill for Admin approval before payment.", variant: "confirmation", details: [{label:"Patient / visit",value:`${currentVisit.patientName} · #${visitId}`},{label:"Amount",value:`${money(expected)}`}, ...(combined ? [{label:"Payment method",value:method}] : [])], confirmLabel: combined || zeroCharge ? "Confirm & checkout" : "Request approval" })) return;
    const ok = await act(async () => {
      const freshRows = (await getCheckoutQueue()).filter(row => row.patientVisitId === visitId);
      if (freshRows.length !== 1 || freshRows[0].consultationStatus !== "SIGNED" || freshRows[0].checkoutStatus !== "PENDING" || freshRows[0].invoiceId != null) throw new Error("Visit billing status changed. Reload before continuing.");
      const existing = await getEncounterInvoices(visitId);
      if (existing.some(entry => entry.patientVisitId !== visitId)) throw new Error("Invoice history belongs to a different visit.");
      if (existing.some(entry => entry.status !== "VOID")) throw new Error("An invoice already exists. Reload to review it.");
      const created = await createInvoice(visitId, lines, discount);
      if (created.patientVisitId !== visitId || created.patientId !== currentVisit.patientId || created.checkoutStatus !== "PENDING") throw new Error("Invoice visit could not be verified.");
      setInvoice(created);
      setInvoices((current) => [created, ...current]);
      setLines([]);
      setDiscount(0);
      if (discount === 0 && created.status === "DRAFT" && created.discountStatus === "NOT_REQUESTED" && Math.round(created.total * 100) === Math.round(expected * 100)) {
        const issued = await issueInvoice(created.id);
        if (issued.id !== created.id || issued.patientVisitId !== visitId || issued.patientId !== currentVisit.patientId || issued.checkoutStatus !== "PENDING" || Math.round(issued.total * 100) !== Math.round(expected * 100)) throw new Error("Issued bill does not match the confirmed amount. Review before recording payment.");
        setInvoice(issued);
        if (zeroCharge) {
          if (issued.status !== "PAID" || issued.outstandingAmount !== 0) throw new Error("Zero balance could not be verified. Reload billing status.");
          await finishCheckout(currentVisit, issued);
        }
        if (combined) {
          if (issued.status !== "ISSUED" || Math.round(issued.outstandingAmount * 100) !== Math.round(expected * 100)) throw new Error("Bill balance changed. Review before recording payment.");
          await recordReceivedPayment(issued, currentVisit, {invoiceId:issued.id,amount:issued.outstandingAmount,method,methodLabel:method === "OTHER" ? methodLabel : "",paymentReference:reference}, true);
        }
      } else if (combined || zeroCharge) {
        throw new Error("A bill was saved for review. The confirmed price or invoice status changed; no payment was recorded. Reload billing status before continuing.");
      }
    }, combined || zeroCharge ? "Billing updated. Review the current status." : "Bill saved for review.", combined ? "payment" : undefined, combined || zeroCharge ? "checkout" : undefined);
    if (!ok) setInvoiceHistoryState("error");
  }

  async function payment(e: FormEvent) {
    e.preventDefault();
    if (!invoice || !selected || busyRef.current || refundPromptRef.current || paymentAttemptPromptRef.current || invoiceHistoryState !== "ready" || !queueKnown || selected.checkoutStatus !== "PENDING" || invoice.patientVisitId !== selected.patientVisitId || selected.invoiceId !== invoice.id) return;
    const currentInvoice = invoice;
    const currentVisit = selected;
    const paymentAmount = Number(amount ?? currentInvoice.outstandingAmount);
    if (!methodChosen || !Number.isFinite(paymentAmount) || paymentAmount <= 0 || paymentAmount > currentInvoice.outstandingAmount || (method === "OTHER" && !methodLabel.trim())) return;
    const fullPayment = Math.round(paymentAmount * 100) === Math.round(currentInvoice.outstandingAmount * 100);
    const request = { invoiceId: currentInvoice.id, amount: paymentAmount, method, methodLabel: method === "OTHER" ? methodLabel : "", paymentReference: reference };
    if (!await confirmBilling({ title: "Confirm payment received?", description: "Record only money actually received. No bank transaction will be initiated.", variant: "confirmation", details: [{label:"Patient / visit",value:`${currentVisit.patientName} · #${currentVisit.patientVisitId}`},{label:"Amount",value:`${money(paymentAmount)}`},{label:"Method",value:method}], confirmLabel: fullPayment ? "Confirm & checkout" : "Record payment" })) return;
    await act(() => recordReceivedPayment(currentInvoice, currentVisit, request, fullPayment), "Payment recorded.", "payment", fullPayment ? "checkout" : undefined);
  }

  async function recordReceivedPayment(currentInvoice: Invoice, currentVisit: CheckoutQueueItem, request: { invoiceId: number; amount: number; method: Payment["method"]; methodLabel: string; paymentReference: string }, fullPayment: boolean) {
      const paymentAmount = request.amount;
      const freshInvoices = await getEncounterInvoices(currentVisit.patientVisitId);
      if (freshInvoices.some(entry => entry.patientVisitId !== currentVisit.patientVisitId)) throw new Error("Invoice history belongs to a different visit.");
      const active = freshInvoices.filter(entry => entry.status !== "VOID");
      if (active.length !== 1 || active[0].checkoutStatus !== "PENDING" || active[0].id !== currentInvoice.id || active[0].patientVisitId !== currentVisit.patientVisitId || !["ISSUED", "PARTIALLY_PAID"].includes(active[0].status) || active[0].outstandingAmount !== currentInvoice.outstandingAmount) throw new Error("Invoice balance or status changed. Verify payment history before continuing.");
      setAmount(paymentAmount.toFixed(2));
      const fingerprint = await paymentRequestFingerprint(request);
      setPaymentAttemptsPending(current => new Set(current).add(currentInvoice.id));
      const attempt = getOrCreateBillingAttempt(staffId, "payment", currentInvoice.id, fingerprint);
      const finishRequest = beginBillingAttemptRequest(staffId);
      let recorded: Invoice;
      try {
        recorded = await addPayment(request.invoiceId, request.amount, request.method, request.methodLabel, request.paymentReference, attempt.idempotencyKey);
      } finally { finishRequest(); }
      if (recorded.id !== currentInvoice.id || recorded.patientVisitId !== currentVisit.patientVisitId || recorded.patientId !== currentVisit.patientId) throw new Error("Payment response could not be verified. Reload billing status before retrying.");
      setInvoice(recorded);
      try { clearBillingAttempt(staffId, "payment", currentInvoice.id); }
      catch (cause) { throw new Error(`Payment was recorded, but its retry key could not be cleared. Verify payment history before continuing. ${cause instanceof Error ? cause.message : ""}`, { cause }); }
      setPaymentAttemptsPending(current => { const next = new Set(current); next.delete(currentInvoice.id); return next; });
      setAmount(null);
      setMethodChosen(false);
      setMethodLabel("");
      setReference("");
      if (!fullPayment) return;
      // Do not charge or record payment again if checkout fails. Only proceed on fresh server-confirmed readiness.
      try {
        await finishCheckout(currentVisit, recorded);
      } catch (cause) {
        throw new Error(`Payment recorded successfully. Checkout was not confirmed. Do not record the payment again; reload billing status. ${cause instanceof Error ? cause.message : ""}`, { cause });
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
        description: `Enter the reason and amount. The refundable balance is ${money(refundable)}.`,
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
    const paymentAmount = Number(amount ?? invoice.outstandingAmount);
    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0 ||
      paymentAmount > invoice.outstandingAmount
    ) {
      setError(`Enter a payment amount greater than zero and no more than ${money(invoice.outstandingAmount)}.`);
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
      description: `Enter an amount up to ${money(refundable)}.`,
      variant: "warning",
      field: { name: "amount", label: "Amount (₹)", type: "number", min: 0.01, max: refundable, step: "any", required: true },
    });
    if (!value) return;
    const refundAmount = Number(value);
    if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > refundable) {
      setError(`Enter a refund amount greater than zero and no more than ${money(refundable)}.`);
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
    <section className="billing-workspace signature-billing-v3">
      <div className="billing-heading">
        <div>
          <h2>Billing and checkout</h2>
          <p>
            Record payments received at the clinic. No payment gateway is connected.
          </p>
        </div>
        {lastReceipt && !queue.some(row => row.patientVisitId === lastReceipt.patientVisitId) && (
          <button className="billing-row-action last-receipt" type="button" disabled={busy}
            onClick={() => void select(lastReceipt)}>Last receipt · Visit #{lastReceipt.patientVisitId}</button>
        )}
      </div>
      <div className="billing-kpis premium-billing-metrics">
        {[
          ["▤", "Awaiting checkout", queueKnown ? queue.length : "Unavailable", "All authorized pending visits"],
          ["▧", "To bill / review", queueKnown ? queue.filter(item => ["Pending billing", "Bill under review"].includes(billingStage(item))).length : "Unavailable", "Not billed or draft invoices"],
          ["₹", "Pending collections", outstandingKnown ? money(outstanding.reduce((total, item) => total + item.outstandingAmount, 0)) : "Unavailable", outstandingKnown ? `${outstanding.length} outstanding invoices` : "Invoice status unavailable"],
          ["✓", "Ready to close", queueKnown ? queue.filter(item => billingStage(item) === "Ready for checkout").length : "Unavailable", "Settled · checkout pending"],
        ].map(([symbol,label,value,note],index) => <article key={label} className={`premium-billing-metric metric-${index}`}><i aria-hidden="true">{symbol}</i><div><span>{label}</span><strong>{value}</strong><small>{note}</small></div></article>)}
      </div>
      {error && !selected && (
        <p className="staff-inline-error" role="alert">
          {error}
        </p>
      )}
      {targetNotice && <p className="staff-inline-error" role="status">{targetNotice}</p>}


      <div className="billing-layout billing-layout--queue">
        <section className="billing-panel billing-queue-panel">
          <header>
            <div><h3>Checkout queue</h3><p className="billing-muted">Choose an encounter to manage billing.</p></div>
            <span>{queue.length}</span>
          </header>
      <div className="billing-filters">
        <input aria-label="Search patient, patient ID or visit ID" placeholder="Search patient name, patient ID or visit ID" value={searchName} onChange={e => {setSearchName(e.target.value);setPage(1);}} />
        <select aria-label="Doctor" value={doctorFilter} onChange={e => {setDoctorFilter(e.target.value);setPage(1);}}><option value="">All doctors</option>{doctors.map(d => <option key={d} value={d}>{d}</option>)}</select>

        <button type="button" onClick={() => void reloadQueue().catch((c) => setError(c instanceof Error ? c.message : "Could not refresh."))}>Refresh</button>
      </div>
      <div className="premium-billing-segments" role="group" aria-label="Billing stage">
        {([ ["", "All pending"], ["billing", "To bill / review"], ["payment", "Payment due"], ["checkout", "Checkout review"] ] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={stageFilter === value} onClick={() => {setStageFilter(value);setPage(1);}}>{label}</button>)}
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
                <th>Patient / visit</th><th>Assigned doctor</th><th>Billing status</th><th>Balance due</th><th>Next action</th>
              </tr>
            </thead>
            <tbody>
              {pagedQueue.map((item) => (
                <tr key={item.patientVisitId}>
                  <td><div className="premium-billing-patient"><span aria-hidden="true" className="premium-billing-avatar">{item.patientName.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</span><div><strong>{item.patientName}</strong><small className="signature-visit-id">Patient #{item.patientId} · Visit #{item.patientVisitId}</small></div></div></td>
                  <td>{item.assignedDoctorName || "—"}</td>
                  <td><span className={`billing-status ${(item.invoiceStatus || "none").toLowerCase()}`}>{billingStage(item)}</span></td>
                  <td className="billing-currency">{item.invoiceId != null && Number.isFinite(item.outstandingBalance) ? `${money(item.outstandingBalance)}` : "—"}</td>
                  <td>
                    <button className="billing-row-action" type="button" disabled={busy} onClick={() => void select(item)}>{billingStage(item) === "Ready for checkout" ? "Complete checkout" : ["Awaiting payment", "Balance due"].includes(billingStage(item)) ? "Collect payment" : "Open billing"}</button>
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
          open={!!selected}
          title={selected?.patientName || "Billing"}
          subtitle={selected ? `Patient #${selected.patientId} · Visit #${selected.patientVisitId} · ${selected.assignedDoctorName || "Doctor not recorded"}` : ""}
          closeDisabled={busy || checkoutView !== "details"}
          onClose={async () => {
            if (busyRef.current || completionPendingRef.current || refundPromptRef.current || paymentAttemptPromptRef.current || selectionConfirmPending.current) return;
            if (hasUnsavedEntries) {
              selectionConfirmPending.current = true;
              try {
                if (!await leaveGuardRef.current?.()) return;
              } finally {
                selectionConfirmPending.current = false;
              }
            }
            resetDrawer();
          }}
        >
        <div className="signature-billing-intro"><span>Billing &amp; checkout</span><span className={`billing-status ${checkoutView === "completed" || (checkoutView === "details" && selected?.checkoutStatus === "COMPLETE") ? "paid" : ""}`}>{checkoutView === "processing" ? "Processing" : checkoutView === "completed" ? "Completed" : selected ? (selected.checkoutStatus === "COMPLETE" ? "Completed" : invoiceHistoryState !== "ready" || !queueKnown ? "Verify billing status" : billingStage(selected)) : ""}</span></div>
        {error && <p className="staff-inline-error" role="alert">{error}</p>}
        {checkoutView !== "details" ? (
          <div className="signature-checkout-stage" role="status" aria-live="polite" aria-atomic="true">
            <div className="signature-checkout-stage-card">
              {checkoutView === "processing" ? (
                <span className="signature-checkout-spinner" aria-hidden="true" />
              ) : (
                <span className="signature-checkout-verified" aria-hidden="true">✓</span>
              )}
              <h3>{checkoutView === "processing" ? "Completing checkout…" : "Checkout complete"}</h3>
              <p>{checkoutView === "processing" ? "Verifying the invoice and checkout. Please wait; do not retry the payment." : "The checkout is verified. Choose View receipt or Done in the confirmation."}</p>
            </div>
          </div>
        ) : (
          <>
        {success && selected?.checkoutStatus !== "COMPLETE" && invoiceHistoryState === "ready" && <p className="billing-success" role="status">{success}</p>}
        <section className="billing-panel">
          {!selected ? (
            <p className="billing-muted">
              Select an encounter to review its invoice and payments.
            </p>
          ) : invoiceHistoryState === "loading" ? (
            <p role="status">Loading invoice history for the selected encounter…</p>
          ) : invoiceHistoryState === "error" && !(selected.checkoutStatus === "COMPLETE" && invoice?.patientVisitId === selected.patientVisitId) ? (
            <button type="button" disabled={busy} onClick={() => void reloadSelectedBilling()}>Reload billing status</button>
          ) : (
            <>
              {!invoice ? (
                <form
                  className="billing-form"
                  onSubmit={(event) => void draft(event)}
                >
                  <fieldset disabled={busy} className="signature-form-fields"><div className="bill-choices"><h4>Services</h4><p className="billing-muted">Select the services provided during this visit. Displayed unit charges include applicable tax.</p>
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
                  {consultationServices.length === 1 ? (() => {
                    const service = consultationServices[0];
                    const included = lines.some(row => row.serviceId === service.id);
                    return <label className="signature-consult-switch">
                      <span><strong>Consultation fee</strong><small>{included ? "Included in bill" : "Not included"} · {service.name}</small></span>
                      <b>{money(serviceTotal(service))}</b>
                      <input type="checkbox" role="switch" aria-label="Include consultation fee" checked={included} onChange={event => chooseConsultation(event.target.checked ? service.id : 0)} />
                      <span className="signature-switch-track" aria-hidden="true"/>
                    </label>;
                  })() : consultationServices.length > 1 && <label>Consultation fee
                    <select value={lines.find(row => consultationServices.some(service => service.id === row.serviceId))?.serviceId ?? 0}
                      onChange={event => chooseConsultation(Number(event.target.value))}>
                      <option value={0}>Not included</option>
                      {consultationServices.map(service => <option key={service.id} value={service.id}>{service.name} · {money(serviceTotal(service))}</option>)}
                    </select>
                  </label>}
                  {additionalServices.length > 0 && <div className="signature-charge-group" role="group" aria-label="Additional services"><h5>Additional services <small>Optional</small></h5><div className="signature-addons">
                    {additionalServices.map(service => <label key={service.id} className="signature-charge-card"><input type="checkbox" checked={lines.some(row => row.serviceId === service.id)} onChange={e => toggleService(service.id, e.target.checked)} /><span>{service.name}</span><strong>{money(serviceTotal(service))}</strong></label>)}
                  </div></div>}
                  <details className="signature-billing-details" open={discount > 0 || undefined}><summary>More billing options</summary>
                    {lines.filter(line => additionalServices.some(service => service.id === line.serviceId)).map(line => (
                      <div className="signature-quantity" key={line.serviceId}>
                        <span>{services.find(service => service.id === line.serviceId)?.name}</span>
                        <span className="signature-stepper">
                          <button type="button" aria-label={`Decrease quantity of ${services.find(service => service.id === line.serviceId)?.name}`} disabled={line.quantity <= 1} onClick={() => setLines(current => current.map(row => row.serviceId === line.serviceId ? {...row, quantity: row.quantity - 1} : row))}>−</button>
                          <output>{line.quantity}</output>
                          <button type="button" aria-label={`Increase quantity of ${services.find(service => service.id === line.serviceId)?.name}`} disabled={line.quantity >= 999999} onClick={() => setLines(current => current.map(row => row.serviceId === line.serviceId ? {...row, quantity: row.quantity + 1} : row))}>+</button>
                        </span>
                      </div>
                    ))}
                    <label>Request discount (₹)
                      <input type="number" min="0" max={Math.floor(preview)} step="1" value={discount}
                        onChange={event => setDiscount(Number(event.target.value))}/>
                      <small>Whole rupees only. Admin approval is required.</small>
                    </label>
                    {invalidDiscount && <p role="alert" className="staff-inline-error">Enter a whole-rupee discount.</p>}
                  </details>
                  </div>
                  <div className="bill-review">
                    <h4>Bill summary</h4>
                    <div aria-live="polite" className="bill-items">
                      {!items.length && <span>Select the services provided. No-charge visits require a configured zero-priced service.</span>}
                      {items.map(item => <div key={item.serviceId}>
                        <span>{item.name ?? "Service unavailable"}{item.quantity !== 1 ? ` × ${item.quantity}` : ""}</span>
                        <strong>{money(item.total)}</strong>
                      </div>)}
                      {discount > 0 && <div><span>Discount requested</span><strong>−{money(discount)}</strong></div>}
                    </div>
                    <div className="billing-total" aria-live="polite">
                    Total payable (estimate){" "}
                    <strong>{money(Math.max(0, Math.round((preview - discount + Number.EPSILON) * 100) / 100))}</strong>
                  </div>
                   <small>{discount > preview ? "Discount exceeds charges" : discount > 0 ? "Approval required before payment" : "Payment not recorded"}</small>
                   {discount === 0 && preview > 0 && <div className="signature-method-field"><span>Payment method</span><span className="signature-payment-methods" role="group" aria-label="Payment method">{([["CASH","Cash"],["UPI","UPI"],["CARD","Card"],["OTHER","Other"]] as const).map(([value,label]) => <button type="button" key={value} aria-pressed={methodChosen && method === value} onClick={() => {setMethod(value);setMethodChosen(true);if(value !== "OTHER") setMethodLabel("");}}>{label}</button>)}</span>{method === "OTHER" && <label>Payment method label<input required maxLength={80} value={methodLabel} onChange={e => setMethodLabel(e.target.value)}/></label>}<details className="signature-billing-details"><summary>Payment reference (optional)</summary><label>Reference<input maxLength={180} value={reference} onChange={e => setReference(e.target.value)}/></label></details><small>Confirm only after receiving payment.</small></div>}
                   <button type="submit" disabled={busy || !queueKnown || servicesLoading || !!servicesError || items.some(item => !item.name) || lines.length === 0 || invalidQuantities || invalidDiscount || selected.checkoutStatus !== "PENDING" || discount > preview || (discount === 0 && preview > 0 && !methodChosen) || (discount === 0 && preview > 0 && method === "OTHER" && !methodLabel.trim())}>
                     {busy ? "Processing…" : discount > 0 ? "Request discount approval" : preview === 0 ? "Confirm no-charge checkout" : `Confirm ${money(preview)} received & checkout`}
                   </button></div></fieldset>
                </form>
              ) : (
                <>
                  <div className={`billing-invoice receipt-print${selected.checkoutStatus === "COMPLETE" && invoice.status === "PAID" ? " signature-settled-receipt" : ""}`}>
                    <div className="billing-invoice-title">
                      <div>
                        <small>{selected.checkoutStatus === "COMPLETE" && invoice.status === "PAID" ? "AMOUNT PAID" : "BILL SUMMARY"}</small>
                        <strong className="signature-receipt-amount">{money(selected.checkoutStatus === "COMPLETE" ? invoice.paidAmount : invoice.outstandingAmount)}</strong>
                      </div>
                      {!(selected.checkoutStatus === "COMPLETE" && invoice.status === "PAID") && <span className={`billing-status ${invoice.status.toLowerCase()}`}>{invoice.status.replaceAll("_", " ")}</span>}
                    </div>
                    <p>
                      Issued / created: {new Date(invoice.invoiceDate).toLocaleString()}
                    </p>
                    <div className="billing-invoice-lines">
                      {invoice.lines.map((line) => (
                        <div key={line.id}>
                          <span>
                            {line.serviceName} · {line.quantity} × {money(line.unitPrice)}
                            {line.taxRatePercent
                              ? ` + ${line.taxRatePercent}% tax`
                              : ""}
                          </span>
                          <strong>{money(line.lineTotal)}</strong>
                        </div>
                      ))}
                    </div>
                    <dl>
                      <div>
                        <dt>Subtotal</dt>
                        <dd>{money(invoice.subtotal)}</dd>
                      </div>
                      {invoice.discountAmount !== 0 && <div>
                        <dt>Discount{invoice.discountStatus === "PENDING" ? " (approval pending)" : invoice.discountStatus === "REJECTED" ? " (rejected)" : ""}</dt>
                        <dd>−{money(invoice.discountAmount)}</dd>
                      </div>}
                      <div>
                        <dt>Tax</dt>
                        <dd>{money(invoice.taxAmount)}</dd>
                      </div>
                      <div>
                        <dt>Total</dt>
                        <dd>{money(invoice.total)}</dd>
                      </div>
                      <div>
                        <dt>Paid</dt>
                        <dd>{money(invoice.paidAmount)}</dd>
                      </div>
                      <div className="outstanding">
                        <dt>Outstanding</dt>
                        <dd>{money(invoice.outstandingAmount)}</dd>
                      </div>
                    </dl>
                    <details className="signature-billing-details signature-invoice-meta"><summary>Invoice details</summary><span>{invoice.invoiceNumber}</span></details>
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
                          <details className="signature-billing-details" open={invoice.discountStatus === "PENDING" || invoice.discountStatus === "REJECTED" || undefined}><summary>Draft correction</summary><button
                            type="button"
                            className="billing-secondary"
                            disabled={busy}
                            onClick={() =>
                              void confirm({ title: "Cancel this draft?", description: "The draft will be voided and its history retained. You can prepare a new bill for this visit.", variant: "warning", confirmLabel: "Cancel draft" }, () => act(() => voidInvoice(invoice.id), "Draft invoice voided. Prepare a new bill."))
                            }
                          >
                            Cancel draft & prepare new bill
                          </button></details>
                        </>
                      )}
                      {invoice.status !== "DRAFT" && invoice.status !== "VOID" && (
                        <>
                          <BillingReceipt invoice={invoice} doctorName={selected.assignedDoctorName} />
                          {selected.checkoutStatus === "COMPLETE" && <button type="button" className="signature-receipt-done" disabled={busy} onClick={resetDrawer}>Done</button>}
                          {selected.checkoutStatus === "PENDING" && <details className="signature-billing-details"><summary>Advanced actions</summary><button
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
                          </button></details>}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="billing-tab-content">
                  {invoice.status === "DRAFT" && <div className="signature-draft-notice" role="status"><strong>{invoice.discountStatus === "PENDING" ? "Waiting for Admin approval" : invoice.discountStatus === "REJECTED" ? "Discount not approved" : "Review draft before issue"}</strong><p>{invoice.discountStatus === "PENDING" ? "Payment is blocked until the discount is approved. If the discount or charges are incorrect, cancel the draft and prepare a new bill." : invoice.discountStatus === "REJECTED" ? "Cancel the draft and prepare a corrected bill if needed." : "Verify charges and quantities before issuing the invoice."}</p>{invoice.lines.some(line => !Number.isSafeInteger(line.quantity) || line.quantity < 1 || (consultationServices.some(service => service.code === line.serviceCode) && line.quantity !== 1)) && <p>Some recorded quantities are invalid under the current billing rules. Cancel this draft and prepare a corrected bill.</p>}</div>}
                  {selected.checkoutStatus === "PENDING" && ["ISSUED", "PARTIALLY_PAID"].includes(invoice.status) && (
                    <form
                      className="billing-payment-form"
                      onSubmit={(event) => void payment(event)}
                    >
                      <fieldset disabled={busy} className="signature-form-fields signature-existing-payment">
                      <div className="billing-total"><span>Amount to collect</span><strong>{money(Number(amount ?? invoice.outstandingAmount))}</strong></div>
                      <div className="signature-method-field">
                        <span>Payment method</span>
                        <span className="signature-payment-methods" role="group" aria-label="Payment method">
                          {([ ["CASH", "Cash"], ["UPI", "UPI"], ["CARD", "Card"], ["OTHER", "Other"] ] as const).map(([value, label]) => <button type="button" key={value} disabled={busy} aria-pressed={methodChosen && method === value} onClick={() => { setMethod(value);setMethodChosen(true); if (value !== "OTHER") setMethodLabel(""); }}>{label}</button>)}
                        </span>
                      </div>
                      <details className="signature-billing-details">
                        <summary>More payment options</summary>
                        <label>Partial payment amount
                          <input type="number" required min="0.01" max={invoice.outstandingAmount} step="0.01" value={amount ?? invoice.outstandingAmount.toFixed(2)} onChange={event => setAmount(event.target.value)}/>
                        </label>
                        <button type="button" className="billing-secondary" onClick={() => setAmount(null)}>Use full balance</button>
                        <label>Payment reference (optional)<input maxLength={180} value={reference} onChange={event => setReference(event.target.value)}/></label>
                      </details>
                      <small>Confirm only after receiving payment. No bank transaction is initiated.</small>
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
                      <button type="submit" disabled={busy || !methodChosen || !queueKnown || selected.checkoutStatus !== "PENDING" || selected.invoiceId !== invoice.id || Number(amount ?? invoice.outstandingAmount) <= 0 || Number(amount ?? invoice.outstandingAmount) > invoice.outstandingAmount}>
                        {busy ? "Processing…" : Number(amount ?? invoice.outstandingAmount) === invoice.outstandingAmount ? `Confirm ${money(invoice.outstandingAmount)} received & checkout` : `Confirm ${money(Number(amount ?? invoice.outstandingAmount))} received`}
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
                    </fieldset></form>
                  )}
                  {(invoice.payments.length > 0 || invoice.refunds.length > 0 || invoice.adjustments.length > 0) && <details className="signature-billing-details" open={paymentAttemptsPending.has(invoice.id) || refundAttemptsPending.size > 0 || undefined}><summary>Payments, receipts &amp; adjustments history</summary>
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
                      <b>{money(paymentEntry.amount)}</b>
                      {selected.checkoutStatus === "PENDING" && <>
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
                      </>}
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
                      <b>- {money(refundEntry.amount)}</b>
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
                  </details>}
                  </div>
                  <div className="billing-tab-content">
                  {invoice.status === "PAID" && selected.checkoutStatus === "PENDING" && (
                    <button
                      type="button"
                      disabled={busy || !queueKnown || !selected.checkoutReady || selected.invoiceId !== invoice.id || invoice.outstandingAmount !== 0}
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
                        await act(() => finishCheckout(selected, invoice), "Checkout completed.", undefined, "checkout");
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

      {selected && selected.checkoutStatus === "PENDING" && invoice && invoiceHistoryState === "ready" && (
        <details className="billing-panel billing-checkout-review signature-billing-details" open={invoice?.status === "PAID" && !selected.checkoutReady || undefined}><summary>Checkout details</summary>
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
              <dd>{selected.invoiceId != null && Number.isFinite(selected.invoiceTotal) ? `${money(selected.invoiceTotal)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Paid (net)</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.amountPaid) ? `${money(selected.amountPaid)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Refunds</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.refundedAmount) ? `${money(selected.refundedAmount)}` : "Unavailable"}</dd>
            </div>
            <div>
              <dt>Adjustments</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.adjustmentAmount) ? `${money(selected.adjustmentAmount)}` : "Unavailable"}</dd>
            </div>
            <div className="outstanding">
              <dt>Outstanding</dt>
              <dd>{selected.invoiceId != null && Number.isFinite(selected.outstandingBalance) ? `${money(selected.outstandingBalance)}` : "Unavailable"}</dd>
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
        </details>
      )}

      {invoiceHistoryState === "ready" && invoices.length > 1 && (
        <details className="billing-panel signature-billing-details"><summary>Invoice history</summary>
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
        </details>
      )}
          </>
        )}
        </PatientBillingDrawer>
      </div>
    </section>

  </> );
}

export default BillingWorkspace;
