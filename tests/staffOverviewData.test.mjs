import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countOverviewFollowUps,
  mergeOverviewFlow,
  readCheckoutFlow,
  readFollowUpAppointments,
  readNursingFlow,
  readStaffOpdOverview,
} from "../src/components/staff/staffOverviewData.ts";

const intake = {
  patientVisitId: 7,
  patientName: "Synthetic Patient",
  assignedDoctorName: "Synthetic Doctor",
  status: "WAITING",
  emergencyPriority: true,
  waitingSeconds: 90,
};
const checkout = {
  patientVisitId: 7,
  patientName: "Synthetic Patient",
  assignedDoctorName: "Synthetic Doctor",
  consultationStatus: "SIGNED",
  checkoutStatus: "PENDING",
};

test("Nursing Waiting and Claimed belong to intake, and Checkout supersedes overlapping intake by visit ID", () => {
  const nursing = readNursingFlow([intake, { ...intake, patientVisitId: 8, status: "CLAIMED" }]);
  assert.deepEqual(nursing.map(({ stage, status }) => [stage, status]), [
    ["intake", "Waiting for nursing"], ["intake", "Nursing intake claimed"],
  ]);
  const pending = readCheckoutFlow([checkout, checkout]);
  assert.deepEqual(mergeOverviewFlow(nursing, pending).map(({ visitId, stage }) => [visitId, stage]), [
    [7, "checkout"], [8, "intake"],
  ]);
});

test("incomplete or unexpected queue responses cannot become a count of zero", () => {
  assert.throws(() => readCheckoutFlow({ content: [] }));
  assert.throws(() => readCheckoutFlow([{ ...checkout, checkoutStatus: "COMPLETE" }]));
  assert.throws(() => readNursingFlow([null]));
  assert.throws(() => readNursingFlow([{ ...intake, status: "HANDED_OFF" }]));
  assert.equal(readNursingFlow([{ ...intake, waitingSeconds: -1 }])[0].elapsed, null);
  assert.deepEqual(readCheckoutFlow([]), []);
});

test("follow-ups count distinct appointments scheduled for the clinic date, excluding cancelled and missed", () => {
  const appointment = { followUpId: 1, followUpDate: "2026-12-06", status: "SCHEDULED" };
  const rows = readFollowUpAppointments([
    appointment, appointment,
    { ...appointment, followUpId: 2, status: "COMPLETED" },
    { ...appointment, followUpId: 3, status: "CANCELLED" },
    { ...appointment, followUpId: 4, status: "MISSED" },
    { ...appointment, followUpId: 5, followUpDate: "2026-12-07" },
  ]);
  assert.equal(countOverviewFollowUps(rows, "2026-12-06"), 2);
  assert.equal(countOverviewFollowUps(rows, "2026-12-07"), 1);
  assert.throws(() => readFollowUpAppointments([{ ...appointment, followUpDate: null }]));
});

test("unified Staff OPD overview rejects malformed metrics and duplicate visit cards", () => {
  const item = {
    visitId: 23, patientId: 42, patientName: "Synthetic Patient", visitDate: "2026-12-07",
    assignedDoctorName: "Synthetic Doctor", stage: "waiting", status: "Waiting for doctor",
    emergencyPriority: true, checkInTimestamp: null, waitingSourceTimestamp: null,
    action: "OPERATIONAL_STATUS",
  };
  const valid = {
    snapshot: { clinicDate: "2026-12-07", timezone: "Asia/Kolkata", snapshotTimestamp: "2026-12-07T10:00:00", authorizedScope: "RECEPTION,NURSE,CHECKOUT", pagination: { page: 0, size: 200, returnedElements: 1, hasMore: false, truncated: false } },
    summary: { todaysVisits: 1, waitingForDoctor: 1, withDoctor: 0, completedCheckout: 0 },
    flow: { intake: [], waiting: [item], consultation: [], checkout: [] },
    reconciliationRequiredCount: 0,
  };
  assert.equal(readStaffOpdOverview(valid).summary.waitingForDoctor, 1);
  assert.throws(() => readStaffOpdOverview({ ...valid, summary: { ...valid.summary, todaysVisits: -1 } }));
  assert.throws(() => readStaffOpdOverview({ ...valid, flow: { ...valid.flow, waiting: [item, item] } }));
});
