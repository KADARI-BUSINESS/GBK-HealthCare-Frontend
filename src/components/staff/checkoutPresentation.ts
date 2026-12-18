/** Presentation only: invoice mutations are never used to choose a checkout screen. */
export function checkoutPresentation(
  checkoutProcessing: boolean,
  busy: boolean,
  completionPending: boolean,
): "processing" | "completed" | "details" {
  // Keep the same processing surface through all server calls, including
  // reconciliation after the checkout response. Hold a verified completion
  // until the receptionist explicitly chooses to view its receipt or leave.
  if (checkoutProcessing || (busy && completionPending)) return "processing";
  return completionPending ? "completed" : "details";
}
