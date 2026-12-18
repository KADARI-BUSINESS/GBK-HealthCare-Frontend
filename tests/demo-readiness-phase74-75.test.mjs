import test from "node:test";
import assert from "node:assert/strict";
import { readQueueSummary, verifyPrintableConsultation, verifyPrintablePrescription, verifiedNursingHandoff } from "../src/api/demoReadiness.ts";

const signed = { queueEntryId: 21, patientVisitId: 51, consultationStatus: "SIGNED", signedAt: "2026-12-18T12:00:00" };
const addendum = { id: 1, patientVisitId: 51, doctorId: 2, createdAt: "2026-12-18T12:10:00", text: "Synthetic clarification" };
const rx = { id: 11, patientVisitId: 51, status: "SIGNED", signedAt: signed.signedAt, items: [{ medicineName: "Synthetic medicine" }] };

test("zero totals are valid; signed and checkout events are independent", () => {
  assert.deepEqual(readQueueSummary({ clinicDate: "2026-12-18", signedToday: 0, checkoutCompletedToday: 2 }), { clinicDate: "2026-12-18", signedToday: 0, checkoutCompletedToday: 2 });
});
test("missing, malformed or negative queue totals cannot masquerade as zero", () => {
  for (const bad of [null, {}, { clinicDate: "2026-12-18", signedToday: 0, checkoutCompletedToday: -1 }, { clinicDate: "18-12-2026", signedToday: 1, checkoutCompletedToday: 0 }, { clinicDate: "2026-12-18", signedToday: "1", checkoutCompletedToday: 0 }]) assert.throws(() => readQueueSummary(bad));
});
test("signed consultation and matching dated addenda are printable", () => {
  assert.deepEqual(verifyPrintableConsultation(21, 51, signed, [addendum]), { consultation: signed, addenda: [addendum] });
});
test("draft, missing signature, wrong encounter, wrong visit or cross-visit addenda fail closed", () => {
  for (const record of [{ ...signed, consultationStatus: "DRAFT" }, { ...signed, signedAt: null }, { ...signed, queueEntryId: 22 }, { ...signed, patientVisitId: 52 }]) assert.throws(() => verifyPrintableConsultation(21, 51, record, []));
  assert.throws(() => verifyPrintableConsultation(21, 51, signed, [{ ...addendum, patientVisitId: 52 }]));
});
test("verified signed prescription can print and retains server data", () => {
  assert.equal(verifyPrintablePrescription(51, 11, [rx]), rx);
});
test("draft, discarded, duplicates, wrong visit, missing medicine or signing time cannot print", () => {
  for (const history of [[{ ...rx, status: "DRAFT" }], [{ ...rx, status: "DISCARDED" }], [rx, rx], [rx, { ...rx, id: 12, patientVisitId: 52 }], [{ ...rx, items: [] }], [{ ...rx, signedAt: null }], []]) assert.throws(() => verifyPrintablePrescription(51, 11, history));
});

test("nursing report source must be the same visit and a signed handoff", () => {
  const nursing = { patientVisitId: 51, intake: { recordState: "HANDED_OFF", signedAt: signed.signedAt, bpSystolic: 125 } };
  assert.equal(verifiedNursingHandoff(51, nursing), nursing);
  assert.equal(verifiedNursingHandoff(52, nursing), null);
  assert.equal(verifiedNursingHandoff(51, { ...nursing, intake: { ...nursing.intake, recordState: "DRAFT" } }), null);
  assert.equal(verifiedNursingHandoff(51, null), null);
});
