# GBK local demo regression gate

Use synthetic patients only with the local OPD test profile.
Do not run this checklist against a real clinic or production.

## Automated checks

- `npm test`: five regression suites, 39 tests at this baseline.
- `npm run verify:demo`: regression tests and TypeScript/Vite production build.
- Backend: see the Phase 7.5 patch README for targeted tests. Confirm zero failures/errors.
- Review existing lint findings separately; do not suppress checks or rewrite unrelated screens.

## Manual browser checks

- [ ] Reception registration, search and check-in select the correct patient/visit.
- [ ] Nursing intake saves, reopens and hands off the same encounter.
- [ ] In two open tabs, change notes without saving in A; save a different draft in B.
      Save A returns 409, B's saved content remains and A's unsaved text is preserved.
- [ ] Save two medicine entries. Open review in A, edit a medicine and save in B,
      then confirm A. Stale review returns 409; consultation and Rx stay unsigned.
- [ ] Reopen fresh review and complete once; consultation and current Rx signed,
      checkout pending. No duplicate signing and no editable signed clinical notes.
- [ ] Create a follow-up and reopen the visit. Existing appointment is shown.
- [ ] Signed prescription and consultation print previews: correct visit, doctor,
      medicine/notes, date; short records fit A4. Long records must not omit text.
- [ ] Pending checkout shows correct visits and accurate existing balances.
- [ ] Synthetic invoice with consultation and additional service totals accurately.
- [ ] Payment, applicable refund/adjustment and checkout retain correct amounts,
      existing rules and audit trail. Completed encounter leaves pending queue.
- [ ] On a new synthetic full-payment checkout, observe the drawer with browser
      Network throttling. It must stay on one processing card through invoice
      creation, issue, payment and checkout. No DRAFT, ISSUED or PAID forms flash.
      The receipt stays hidden until View receipt; Done returns to the queue.
- [ ] Check the same presentation for a valid zero-charge checkout, an existing
      invoice's final payment, and an already-paid encounter's manual checkout.
      Partial payments and discount approval still show their ordinary invoice forms.
- [ ] In the local test environment only, simulate a failed request before payment
      and one after payment but before checkout. No false completion popup; the
      error and reload/recovery controls become visible. Reload to verify persisted
      state before any retry. Never record a received payment again just to retry checkout.
- [ ] While processing, Close/Escape and duplicate action buttons cannot submit
      or dismiss the checkout. Confirm the one success modal opens after verification.
- [ ] Reload and verify completed invoice is not chargeable a second time.
- [ ] Verify queue counters, history and dashboard match persisted workflow.
- [ ] Navigation works at 1366x768 and 1920x1080; test keyboard and narrow layout.
- [ ] Locally simulate unavailable API and expired login. No false save/checkout success.
- [ ] No new unexpected console errors during normal use (expected 409 on stale tests).
- [ ] Review deployment checklist, local baseline commit and rollback plan.
- [ ] No production deployment or real patient pilot before explicit release approval.

## Deferred beyond the scoped performance patch

No UI component rewrite, browser automation framework or data pagination in this patch.
Collect real production-like latency in a safe staging environment before claiming
a production speedup. Patient data isolation, security/backup/restore and monitoring
are separate production gates. Messaging integrations remain disabled/deferred.
