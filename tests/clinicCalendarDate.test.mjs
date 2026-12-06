import assert from "node:assert/strict";
import { test } from "node:test";
import { clinicCalendarDate } from "../src/components/common/clinicCalendarDate.ts";

test("prescription and follow-up dates switch at midnight in India", () => {
  assert.equal(clinicCalendarDate(new Date("2026-12-05T18:29:59Z")), "2026-12-05");
  assert.equal(clinicCalendarDate(new Date("2026-12-05T18:30:00Z")), "2026-12-06");
});
