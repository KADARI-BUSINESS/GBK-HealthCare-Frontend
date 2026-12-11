import assert from "node:assert/strict";
import { test } from "node:test";
import { checkInReceiptSlot, createReceptionCheckInAttempt, ReceptionRequestError } from "../src/api/receptionCheckInAttempt.ts";

function registration(key = "registration-key") {
  return {
    requestKey: key, encounterType: "NEW", assignedDoctorId: 7, emergencyPriority: true,
    emergencyNote: "Test note", newPatient: {
      fullName: "Test Patient", age: 35, gender: "Other", visitDate: "2026-12-05",
      phone: "9876543210", email: "patient@example.test",
    },
  };
}

test("an ambiguous failure locks new submissions and retries the original key and full payload", async () => {
  const original = registration();
  const sent = [];
  const attempt = createReceptionCheckInAttempt(async (payload) => {
    sent.push(structuredClone(payload));
    if (sent.length === 1) throw new TypeError("Connection lost after send");
    if (sent.length === 2) throw new ReceptionRequestError(409, "Concurrent request");
    return { visitId: 52 };
  });
  await assert.rejects(attempt.submit(original), TypeError);
  assert.equal(attempt.hasUnconfirmedAttempt(), true);
  original.newPatient.email = "changed@example.test";
  original.assignedDoctorId = 8;
  original.requestKey = "changed-key";
  assert.throws(() => attempt.submit(original), /Resolve the previous check-in/);
  await assert.rejects(attempt.retry(), { status: 409 });
  assert.equal(attempt.hasUnconfirmedAttempt(), true);
  assert.deepEqual(await attempt.retry(), { visitId: 52 });
  assert.deepEqual(sent, [registration(), registration(), registration()]);
  assert.equal(attempt.hasUnconfirmedAttempt(), false);
  assert.throws(() => attempt.retry(), /No check-in/);
});

test("definitive first rejection allows correction or another legitimate shared-phone registration", async () => {
  let calls = 0;
  const attempt = createReceptionCheckInAttempt(async () => {
    calls++;
    if (calls === 1) throw new ReceptionRequestError(422, "Doctor is unavailable");
    return { visitId: calls };
  });
  await assert.rejects(attempt.submit(registration()), { status: 422 });
  assert.equal(attempt.hasUnconfirmedAttempt(), false);
  assert.deepEqual(await attempt.submit(registration("corrected")), { visitId: 2 });
  const sharedPhone = registration("different-patient-same-phone");
  sharedPhone.newPatient.fullName = "Another Test Patient";
  assert.deepEqual(await attempt.submit(sharedPhone), { visitId: 3 });
});

test("transport timeouts, server errors and a missing confirmation all lock the attempt", async () => {
  for (const send of [
    async () => { throw new ReceptionRequestError(408, "Timeout"); },
    async () => { throw new ReceptionRequestError(503, "Upstream unavailable"); },
    async () => undefined,
  ]) {
    const attempt = createReceptionCheckInAttempt(send);
    await assert.rejects(attempt.submit(registration()));
    assert.equal(attempt.hasUnconfirmedAttempt(), true);
    assert.throws(() => attempt.submit(registration("new-key")), /Resolve the previous check-in/);
  }
});

test("a second submission is blocked synchronously while a send is in flight", async () => {
  let resolve;
  let calls = 0;
  const attempt = createReceptionCheckInAttempt(() => {
    calls++;
    return new Promise((complete) => { resolve = complete; });
  });
  const inFlight = attempt.submit(registration());
  assert.throws(() => attempt.submit(registration("duplicate")), /Resolve the previous check-in/);
  assert.throws(() => attempt.retry(), /No check-in/);
  resolve({ visitId: 10 });
  await inFlight;
  assert.equal(calls, 1);
});

test("an initial conflict retains the original lookup key and stays unresolved", async () => {
  const changes = [];
  const attempt = createReceptionCheckInAttempt(async () => {
    throw new ReceptionRequestError(409, "Concurrent check-in");
  }, {
    remember: (key) => changes.push(["remember", key]),
    clear: (key) => changes.push(["clear", key]),
  });
  await assert.rejects(attempt.submit(registration()), { status: 409 });
  assert.equal(attempt.hasUnconfirmedAttempt(), true);
  assert.deepEqual(changes, [["remember", "registration-key"]]);
});

test("receipt slots contain only the UUID and are isolated by staff identity", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const key = "00000000-0000-4000-8000-000000000001";
  const actor = checkInReceiptSlot(7, storage);
  actor.remember(key);
  assert.deepEqual([...values.values()], [key]);
  assert.equal(checkInReceiptSlot(7, storage).read(), key);
  assert.equal(checkInReceiptSlot(8, storage).read(), null);
  actor.clear("another-attempt");
  assert.equal(actor.read(), key);
  actor.clear(key);
  assert.equal(actor.read(), null);
});

test("complaint text survives exact-payload replay while reload recovery stores only the UUID", async () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const key = "00000000-0000-4000-8000-000000000002";
  const payload = { ...registration(key), patientReportedComplaints: "Synthetic concern\nSecond line" };
  const originalBody = JSON.stringify(payload);
  const bodies = [];
  const attempt = createReceptionCheckInAttempt(async (request) => {
    bodies.push(JSON.stringify(request));
    if (bodies.length === 1) throw new TypeError("Connection interrupted");
    return { visitId: 54 };
  }, checkInReceiptSlot(7, storage));

  await assert.rejects(attempt.submit(payload), TypeError);
  payload.patientReportedComplaints = "Different synthetic concern";
  assert.equal(checkInReceiptSlot(7, storage).read(), key);
  assert.deepEqual([...values.values()], [key]);

  await attempt.retry();

  assert.deepEqual(bodies, [originalBody, originalBody]);
  assert.equal(checkInReceiptSlot(7, storage).read(), null);
});
