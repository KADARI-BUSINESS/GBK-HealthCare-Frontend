import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createReceptionQueueRefresh } from "../src/components/staff/receptionQueueRefresh.ts";
import { addRecentCheckIn } from "../src/components/staff/recentCheckInHistory.ts";

test("queue accepts real zero counts and preserves the last successful timestamp on failure", async () => {
  const values = [{ waitingForNursing: 0, emergencyWaiting: 0 }, undefined, new Error("offline")];
  const queue = createReceptionQueueRefresh(async () => {
    const next = values.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  assert.deepEqual(queue.getSnapshot(), { status: "loading", lastSuccessfulAt: null });
  await queue.refresh();
  const first = queue.getSnapshot();
  assert.equal(first.status, "ready");
  assert.deepEqual(first.counts, { waitingForNursing: 0, emergencyWaiting: 0 });
  assert.ok(Number.isFinite(Date.parse(first.lastSuccessfulAt)));
  await queue.refresh();
  assert.deepEqual(queue.getSnapshot(), { status: "unavailable", lastSuccessfulAt: first.lastSuccessfulAt });
  await queue.refresh();
  assert.deepEqual(queue.getSnapshot(), { status: "error", lastSuccessfulAt: first.lastSuccessfulAt });
});

test("queue does not treat malformed or partial counts as zero", async () => {
  for (const mock of [{ waitingForNursing: 0 }, { waitingForNursing: 0, emergencyWaiting: -1 }, { waitingForNursing: "0", emergencyWaiting: 0 }]) {
    const queue = createReceptionQueueRefresh(async () => mock);
    await queue.refresh();
    assert.deepEqual(queue.getSnapshot(), { status: "unavailable", lastSuccessfulAt: null });
  }
});

test("manual refreshes join an active request and check-ins coalesce into one trailing refresh", async () => {
  const pending = [];
  const queue = createReceptionQueueRefresh(() => new Promise((resolve) => pending.push(resolve)));
  const updates = [];
  const unsubscribe = queue.subscribe(() => updates.push(queue.getSnapshot()));
  const first = queue.refresh();
  assert.equal(queue.refresh(), first);
  await setImmediate();
  assert.equal(pending.length, 1);
  assert.equal(queue.refresh(true), first);
  assert.equal(queue.refresh(true), first);
  pending.shift()({ waitingForNursing: 1, emergencyWaiting: 0 });
  await setImmediate();
  assert.equal(pending.length, 1);
  assert.equal(queue.getSnapshot().status, "loading");
  assert.deepEqual(updates.map(({ status }) => status), ["loading"]);
  pending.shift()({ waitingForNursing: 2, emergencyWaiting: 1 });
  await first;
  assert.deepEqual(updates.map(({ status }) => status), ["loading", "ready"]);
  assert.deepEqual(queue.getSnapshot().counts, { waitingForNursing: 2, emergencyWaiting: 1 });
  unsubscribe();
});

test("unmount cancels trailing work and a fresh session starts with no previous result", async () => {
  let resolve;
  let calls = 0;
  const queue = createReceptionQueueRefresh(() => {
    calls++;
    return new Promise((complete) => { resolve = complete; });
  });
  const unsubscribe = queue.subscribe(() => {});
  const first = queue.refresh();
  await setImmediate();
  void queue.refresh(true);
  unsubscribe();
  resolve({ waitingForNursing: 3, emergencyWaiting: 0 });
  await first;
  assert.equal(calls, 1);
  const fresh = createReceptionQueueRefresh(async () => undefined);
  assert.deepEqual(fresh.getSnapshot(), { status: "loading", lastSuccessfulAt: null });
});

function confirmedVisit(visitId) {
  return {
    visitId, patientId: 7, patientName: "Test Record", assignedDoctorName: "Test Doctor",
    encounterType: "NEW", emergencyPriority: false, nursingQueueStatus: "WAITING",
  };
}

test("recent history uses the confirmed visit ID, preserving the original confirmation on retry", () => {
  const details = { confirmedAt: "2026-01-01T10:00:00Z", age: 0, gender: "Other" };
  const result = { ...confirmedVisit(11), emergencyNote: "Do not retain", mobileNumber: "Do not retain" };
  const recent = addRecentCheckIn([], result, details);
  assert.deepEqual(recent, [{ ...confirmedVisit(11), ...details }]);
  assert.equal(addRecentCheckIn(recent, result, { confirmedAt: "2026-01-01T10:01:00Z" }), recent);
  assert.equal(addRecentCheckIn(recent, confirmedVisit(undefined), details), recent);
  assert.deepEqual(addRecentCheckIn(recent, confirmedVisit(12), details).map(({ visitId }) => visitId), [12, 11]);
});

test("history keeps the 20 latest visits and leaves unavailable demographics unset", () => {
  let recent = [];
  for (let id = 1; id <= 24; id++) {
    recent = addRecentCheckIn(recent, confirmedVisit(id), { confirmedAt: "2026-01-01T10:00:00Z" });
  }
  assert.deepEqual(recent.map(({ visitId }) => visitId), Array.from({ length: 20 }, (_, index) => 24 - index));
  assert.equal(recent[0].age, undefined);
  assert.equal(recent[0].gender, undefined);
});
