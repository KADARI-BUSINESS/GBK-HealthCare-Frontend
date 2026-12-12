import assert from "node:assert/strict";
import { test } from "node:test";
import { filterNursingQueue } from "../src/components/staff/nursingQueueFilters.ts";

const rows = [
  { queueEntryId: 1, patientVisitId: 501, patientId: 101, patientName: "Asha Rao", assignedDoctorId: 7, emergencyPriority: true, claimedByStaffId: 4 },
  { queueEntryId: 2, patientVisitId: 502, patientId: 102, patientName: "Bala Das", assignedDoctorId: 8, emergencyPriority: false, claimedByStaffId: 4 },
  { queueEntryId: 3, patientVisitId: 503, patientId: 103, patientName: "Chitra Sen", assignedDoctorId: null, emergencyPriority: false, claimedByStaffId: 9 },
];

const filters = (overrides = {}) => ({ search: "", priority: "all", assignedDoctor: "all", ...overrides });

test("nursing queue search matches patient name, patient ID and visit ID without changing source order", () => {
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ search: "asha" })), [rows[0]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ search: "102" })), [rows[1]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ search: "503" })), [rows[2]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ search: "  " })), rows);
});

test("priority, assigned doctor and current nurse filters compose", () => {
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ priority: "emergency" })), [rows[0]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ priority: "routine" })), [rows[1], rows[2]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ priority: "mine" })), [rows[0], rows[1]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ assignedDoctor: "unassigned" })), [rows[2]]);
  assert.deepEqual(filterNursingQueue(rows, 4, filters({ priority: "mine", assignedDoctor: "7" })), [rows[0]]);
});
