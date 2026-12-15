import { useState } from "react";
import type { Invoice } from "../../api/billing";
import receiptStyles from "./BillingReceipt.css?inline";

import { money } from "./billingMoney";

const dateText = (value: string) => new Date(value).toLocaleString("en-IN");

// All record values are inserted as text nodes, never as HTML.
export default function BillingReceipt({invoice, doctorName}: {invoice: Invoice; doctorName: string | null}) {
  const [error, setError] = useState("");
  const paid = invoice.status === "PAID" && invoice.outstandingAmount === 0;
  const title = paid && invoice.payments.length > 0 ? "Payment receipt" : paid ? "Settled invoice" : "Invoice";
  function openPrint() {
    setError("");
    const popup = window.open("", "_blank", "width=850,height=900");
    if (!popup) { setError("Allow pop-ups for this site to open the print preview."); return; }
    try {
      popup.opener = null;
      const doc = popup.document;
      doc.title = `GBK HealthCare — ${title}`;
      doc.documentElement.lang = "en";
      const el = (tag: string, text = "", cls = "") => {const node=doc.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
      const style=el("style",receiptStyles);doc.head.append(style);
      const main=el("main","","receipt-sheet");
      const header=el("header","","receipt-header");
      const brand=el("div");brand.append(el("h1","GBK HealthCare"),el("p","Outpatient clinic"));
      const heading=el("div","","receipt-heading");heading.append(el("h2",title),el("p",paid ? "Settled" : invoice.status.replaceAll("_"," ")));
      header.append(brand,heading);main.append(header);
      const identity=el("section","","receipt-identity");
      const patient=el("div");patient.append(el("h3","Patient details"),el("strong",invoice.patientName),el("p",`Patient #${invoice.patientId} · Visit #${invoice.patientVisitId}`),el("p",doctorName || "Doctor not recorded"));
      const meta=el("div");meta.append(el("h3","Invoice details"),el("p",invoice.invoiceNumber),el("p",`Invoice date: ${dateText(invoice.invoiceDate)}`));identity.append(patient,meta);main.append(identity);
      function table(headers:string[], rows:string[][]) {
        const t=el("table"), head=el("thead"), hr=el("tr"), body=el("tbody");
        headers.forEach(v=>{const cell=el("th",v);cell.setAttribute("scope","col");hr.append(cell);});head.append(hr);t.append(head);
        rows.forEach(row=>{const tr=el("tr");row.forEach(v=>tr.append(el("td",v)));body.append(tr);});t.append(body);return t;
      }
      main.append(el("h3","Itemized charges"),table(["Service","Qty","Unit price","Tax","Amount"],invoice.lines.map(line=>[line.serviceName,String(line.quantity),money(line.unitPrice),money(line.taxAmount),money(line.lineTotal)])));
      const totals=el("section","","receipt-totals");
      function total(label:string,value:number,cls="") {const row=el("div","",cls);row.append(el("span",label),el("strong",money(value)));totals.append(row);}
      total("Subtotal",invoice.subtotal);if(invoice.discountAmount!==0)total("Discount",-invoice.discountAmount);total("Tax",invoice.taxAmount);total("Invoice total",invoice.total);
      if(invoice.adjustments.length)total("Recorded adjustments",invoice.adjustments.reduce((sum,a)=>sum+a.amount,0));
      total("Paid (net)",invoice.paidAmount,"receipt-paid");total("Balance due",invoice.outstandingAmount);main.append(totals);
      if(invoice.payments.length)main.append(el("h3","Recorded payments"),table(["Receipt / date","Method / reference","Amount"],invoice.payments.map(p=>[`${p.receiptNumber}\n${dateText(p.paidAt)}`,`${p.method === "OTHER" ? p.methodLabel || "Other" : p.method}${p.reference ? `\n${p.reference}` : ""}`,money(p.amount)])));
      if(invoice.refunds.length)main.append(el("h3","Refunds"),table(["Reference / date","Amount"],invoice.refunds.map(r=>[`${r.refundReference || `Refund #${r.id}`}\n${dateText(r.refundedAt)}`,money(r.amount)])));
      if(invoice.adjustments.length)main.append(el("h3","Adjustments"),table(["Reference / date","Amount"],invoice.adjustments.map(a=>[`Adjustment #${a.id}\n${dateText(a.createdAt)}`,money(a.amount)])));
      main.append(el("footer","Thank you for choosing GBK HealthCare. · Computer-generated document."));
      const toolbar=el("div","","receipt-toolbar");const print=el("button","Print / Save as PDF");print.addEventListener("click",()=>popup.print());toolbar.append(print);doc.body.replaceChildren(toolbar,main);popup.focus();
    } catch {popup.close();setError("Could not prepare the receipt. Please try again.");}
  }
  return <div className="signature-print-control"><button type="button" className="billing-secondary signature-print-button" onClick={openPrint}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M6 9V3h12v6M6 18H3v-7h18v7h-3M6 14h12v7H6z"/></svg> {paid && invoice.payments.length > 0 ? "Print receipt" : "Print invoice"}</button>{error && <p role="alert">{error}</p>}</div>;
}
