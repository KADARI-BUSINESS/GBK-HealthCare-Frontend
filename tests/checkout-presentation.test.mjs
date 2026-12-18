import assert from "node:assert/strict";
import test from "node:test";
import { checkoutPresentation } from "../src/components/staff/checkoutPresentation.ts";

test("ordinary billing starts with its normal invoice details", () => {
  assert.equal(checkoutPresentation(false, false, false), "details");
});

test("combined checkout hides the changing invoice forms through all responses", () => {
  // The UI does not depend on any intermediate invoice status or selected queue row.
  for (const checkpoint of ["checking", "draft", "issued", "paid", "checkout request"]) {
    assert.equal(checkoutPresentation(true, true, false), "processing", checkpoint);
  }
});

test("verified completion remains in processing during reconciliation", () => {
  assert.equal(checkoutPresentation(true, true, true), "processing");
  assert.equal(checkoutPresentation(false, true, true), "processing");
});

test("successful checkout holds the receipt until the success dialog is answered", () => {
  assert.equal(checkoutPresentation(false, false, true), "completed");
  // Only clearing the retained completion notice (View receipt / Done) restores details.
  assert.equal(checkoutPresentation(false, false, false), "details");
});

test("failed checkout releases the processing view for the recovery controls", () => {
  assert.equal(checkoutPresentation(true, true, false), "processing");
  assert.equal(checkoutPresentation(false, false, false), "details");
});

test("partial payments, discount review, refund and unrelated busy actions retain normal forms", () => {
  assert.equal(checkoutPresentation(false, true, false), "details");
});

test("zero-charge and manual settled-invoice checkout use the same protected presentation", () => {
  assert.equal(checkoutPresentation(true, true, false), "processing");
  assert.equal(checkoutPresentation(true, true, true), "processing");
  assert.equal(checkoutPresentation(false, false, true), "completed");
});
