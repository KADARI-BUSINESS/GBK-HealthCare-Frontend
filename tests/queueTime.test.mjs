import assert from "node:assert/strict";
import { test } from "node:test";
import { formatClinicCheckIn, formatQueueElapsed } from "../src/components/staff/queueTime.ts";

test("long queue waits keep their full duration in readable units", () => {
  assert.equal(formatQueueElapsed(24848 * 60), "17d 6h");
  assert.equal(formatQueueElapsed(3750), "1h 2m");
  assert.equal(formatQueueElapsed(60), "1 min");
  assert.equal(formatQueueElapsed(0), "< 1 min");
  assert.equal(formatQueueElapsed(-1), "Duration unavailable");
});

test("local timestamps are interpreted in IST and explicit offsets are respected", () => {
  assert.equal(formatClinicCheckIn("2026-12-05T10:00:00"), formatClinicCheckIn("2026-12-05T04:30:00Z"));
  assert.match(formatClinicCheckIn("2026-12-05T10:00:00"), /10:00.*IST/);
  assert.equal(formatClinicCheckIn("invalid"), "Time unavailable");
});
