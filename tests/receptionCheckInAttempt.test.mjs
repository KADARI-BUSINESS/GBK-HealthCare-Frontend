import assert from "node:assert/strict";
import { test } from "node:test";
import { createReceptionCheckInAttempt, ReceptionRequestError } from "../src/api/receptionCheckInAttempt.ts";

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
