import assert from "node:assert/strict";
import { test } from "node:test";
import { scheduleEffect } from "../src/components/common/scheduleEffect.ts";

test("cleanup before the microtask skips the superseded read", async () => {
  let started = false;
  const cleanup = scheduleEffect(() => { started = true; });
  cleanup();
  await Promise.resolve();
  assert.equal(started, false);
});

test("cleanup aborts the active read signal", async () => {
  const signal = await new Promise(resolve => {
    const cleanup = scheduleEffect(signal => resolve({ signal, cleanup }));
  });
  assert.equal(signal.signal.aborted, false);
  signal.cleanup();
  assert.equal(signal.signal.aborted, true);
});
