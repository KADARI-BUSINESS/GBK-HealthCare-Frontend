import React from "react";
import { createRoot } from "react-dom/client";
import "../src/index.css";
import "../src/App.css";
import "../src/WorkspaceSystem.css";
import "../src/components/staff/StaffPortal.css";
import { AppDialogProvider } from "../src/components/common/AppDialogProvider";
import BillingWorkspace from "../src/components/staff/BillingWorkspace";

const visit = { patientVisitId: 11, patientId: 22, patientName: "Fixture", consultationStatus: "SIGNED", checkoutStatus: "PENDING", checkoutBlockers: [] };
const services = ["General Consultation", "Service A", "Service B"].map((name, i) => ({
  name, id: i + 1, category: i ? "SERVICE" : "CONSULTATION", active: true,
  currentPrice: 100 * (i + 1), taxRatePercent: i ? 5 : 0,
}));
const posts = [];
const scenario = location.search.slice(1);
let bill;
window.fetch = async (url, init) => {
  const path = String(url).split("/").pop();
  if (init.method === "POST") {
    posts.push(path);
    if (path === "invoices") {
      const { lines } = JSON.parse(init.body);
      bill = { ...visit, id: 8, invoiceNumber: "MOCK", status: "DRAFT", discountStatus: "NOT_REQUESTED",
        subtotal: 600, taxAmount: 25, total: 625, discountAmount: 0, paidAmount: 0, outstandingAmount: 625,
        lines: lines.map(({ serviceId, quantity }) => {
          const service = services[serviceId - 1];
          return { id: serviceId, quantity, serviceName: service.name, unitPrice: service.currentPrice,
            lineTotal: service.currentPrice * (1 + service.taxRatePercent / 100) };
        }), payments: [], adjustments: [], refunds: [] };
    } else if (path === "issue") bill.status = "ISSUED";
    else if (path === "payments") {
      Object.assign(bill, { status: "PAID", paidAmount: 625, outstandingAmount: 0,
        payments: [{ id: 55, receiptNumber: "R55", amount: 625, method: "CASH", paidAt: new Date() }] });
    } else if (path === "complete-checkout") {
      bill.checkoutStatus = "COMPLETE";
      if (scenario === "lost") throw Error("Response lost");
    }
    return Response.json(bill);
  }
  if (path === "checkout-queue") return Response.json(bill?.checkoutStatus === "COMPLETE" ? [] : [{
    ...visit, invoiceId: bill?.id, invoiceStatus: bill?.status, checkoutReady: scenario !== "blocked" && bill?.status === "PAID",
    outstandingBalance: bill?.outstandingAmount ?? 0,
  }]);
  if (path === "services") return Response.json(services);
  return Response.json(path === "invoices" && bill ? [bill] : []);
};

const find = selector => document.querySelector(selector);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function click(selector, twice = false) {
  for (let i = 0; i < 60 && !find(selector); i++) await wait(50);
  const element = find(selector);
  if (!element || element.disabled) throw Error(selector);
  element.click();
  if (twice) element.click();
  await wait(100);
}
async function run() {
  createRoot(find("main")).render(<AppDialogProvider><div className="staff-shell staff-shell--clinical">
    <BillingWorkspace staffId={5} leaveGuardRef={{ current: null }} />
  </div></AppDialogProvider>);
  await click(".billing-row-action");
  await click(".bill-segments input");
  await click(".signature-addons label:first-child input");
  await click(".signature-addons label:last-child input");
  await click(".bill-segments label:last-child input");
  if (!find(".billing-total").textContent.includes("525.00")) throw Error("toggle");
  await click(".bill-segments input");
  await click(".signature-addons input");
  if (!find(".billing-total").textContent.includes("415.00")) throw Error("remove");
  await click(".signature-addons input");
  await click(".signature-payment-methods button");
  const body = find(".billing-drawer-body");
  const action = ".bill-review button[type=submit]";
  const bottom = Math.ceil(find(action).getBoundingClientRect().bottom);
  const size = [innerWidth, innerHeight, body.clientWidth, body.scrollWidth, bottom].join("/");
  if (body.scrollWidth > body.clientWidth || bottom > innerHeight || !find(".billing-total").textContent.includes("625.00")) throw Error(size);
  await click(action, true);
  await click(".confirm-dialog__confirm", true);
  await wait(600);
  if (scenario) {
    if (find(".confirm-dialog--success")) throw Error("unverified success");
    await click(".billing-panel > button");
    if (scenario === "blocked") {
      if (posts.join() !== "invoices,issue,payments" || !find(".billing-tab-content > button:disabled") ||
          find(".billing-payment-form") || body.innerText.includes("Completed")) throw Error("blocked");
      return "PASS " + size;
    }
  } else {
    if (!find(".confirm-dialog--success")) throw Error("success " + posts.join());
    await click(".confirm-dialog__confirm");
  }
  await wait(300);
  if (posts.join() !== "invoices,issue,payments,complete-checkout" || !body.innerText.includes("R55") ||
      !body.innerText.includes("Completed") || /Refund|Adjustment|Complete checkout/.test(body.innerText) ||
      find("td .billing-row-action")) throw Error("receipt");
  await click(".billing-drawer-close");
  await click(".last-receipt");
  if (!find(".billing-drawer-body").innerText.includes("R55") || posts.length !== 4) throw Error("reopen");
  return "PASS " + size;
}
run().then(value => document.title = value).catch(error => document.title = "FAIL " + error.message);
