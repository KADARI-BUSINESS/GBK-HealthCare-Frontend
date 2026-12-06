import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpActions, parseFollowUpDate, receptionClinicDate, searchLoadedFollowUps } from "../src/components/staff/receptionFollowUpRules.ts";

const scheduled = { followUpId: 5, patientId: 9, patientName: "Test Patient", status: "SCHEDULED", checkedInVisitId: null, followUpDate: "2026-12-05" };

test("missed eligibility changes only after the scheduled day ends in Kolkata", () => {
  const beforeMidnight = receptionClinicDate(new Date("2026-12-05T18:29:59Z"));
  const midnight = receptionClinicDate(new Date("2026-12-05T18:30:00Z"));
  assert.equal(beforeMidnight, "2026-12-05");
  assert.equal(midnight, "2026-12-06");
  assert.deepEqual(followUpActions(scheduled, beforeMidnight), {
    due: "today", canCheckIn: true, canCancel: true, canMarkMissed: false,
  });
  assert.equal(followUpActions(scheduled, midnight).canMarkMissed, true);
  assert.equal(followUpActions(scheduled, midnight).due, "overdue");
  assert.equal(followUpActions(scheduled, "2026-12-04").due, "upcoming");
  assert.equal(followUpActions(scheduled, "2026-12-04").canMarkMissed, false);
});

test("linked, terminal, unknown and in-progress follow-ups expose no actions", () => {
  const rows = [
    { ...scheduled, checkedInVisitId: 42 },
    ...["CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "MISSED", "UNKNOWN"].map((status) => ({ ...scheduled, status })),
  ];
  for (const row of rows) {
    assert.deepEqual(followUpActions(row, "2026-12-06"), {
      due: null, canCheckIn: false, canCancel: false, canMarkMissed: false,
    });
  }
});

test("invalid dates are not overdue and missing IDs do not generate check-in actions", () => {
  for (const value of ["", "invalid", "2026-02-29", "2026-13-01", "2026-12-05T00:00:00"]) {
    assert.equal(parseFollowUpDate(value), null);
    assert.equal(followUpActions({ ...scheduled, followUpDate: value }, "2026-12-06").canMarkMissed, false);
  }
  assert.equal(parseFollowUpDate("2028-02-29").toISOString(), "2028-02-29T00:00:00.000Z");
  assert.equal(followUpActions({ ...scheduled, patientId: 0 }, "2026-12-06").canCheckIn, false);
  assert.equal(followUpActions({ ...scheduled, followUpId: 0 }, "2026-12-06").canCancel, false);
});

test("loaded record search matches partial names and exact patient IDs", () => {
  const rows = [scheduled, { ...scheduled, patientId: 90, patientName: "Another Patient" }];
  assert.deepEqual(searchLoadedFollowUps(rows, " test "), [scheduled]);
  assert.deepEqual(searchLoadedFollowUps(rows, "9"), [scheduled]);
  assert.deepEqual(searchLoadedFollowUps(rows, " "), rows);
  assert.deepEqual(searchLoadedFollowUps(rows, "missing"), []);
});
