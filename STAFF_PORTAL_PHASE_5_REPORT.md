# GBK HealthCare Staff Portal - ST-05 Vitals and Doctor Handoff

## Scope and encounter lifecycle

ST-05 extends the existing Royal Violet Nursing workspace in the A + C shell. Reception check-in creates the visit and its Nursing queue entry in the existing Reception transaction. A nurse explicitly claims a waiting queue entry. Claim and release lock the queue row and record audit events. Saving an intake validates the existing fields, locks the entry, checks ownership and appends a draft revision and audit event.

The existing handoff transaction locks the claimed entry, requires a saved revision and assigned Doctor, creates a signed intake snapshot, marks Nursing handed off, advances the encounter to `DOCTOR_WAITING`, creates the Doctor queue entry and records the audit event. ST-05 coordinates the existing save and handoff operations through the frontend and preserves these transaction and role boundaries.

## Navigation and authorized complaint context

Continue to vitals uses the server-confirmed `visitId` from a successful check-in or eligible recovered receipt. The Staff shell retains it in memory for same-document task navigation. It does not place the visit ID in the task URL, browser history state, local storage, or session storage. A reload or opening the link in a new tab opens the standard OPD Queue. A normal click resolves only that visit. A waiting encounter requires the existing explicit claim action. An owned claim can open intake, and another nurse's claim, a handed-off encounter or an unavailable visit is shown with a route back to the queue. The shell retains the NURSE gate and existing leave guards.

`GET /api/nursing/visits/{visitId}/intake-context` is an additive read. It requires active NURSE access and returns the Nursing queue entry ID, visit ID, state, ownership indicator, nullable original patient-reported complaint and nullable handoff confirmation. Complaint text is returned only to the current claimant while the claim is active. The original checking-in staff member or former claimant can verify a handed-off state while they still have NURSE access. The handoff confirmation is limited to the former claimant, and unrelated nurses receive an unavailable response for a historical encounter. Existing queue, directory and Doctor responses retain their scope. The read does not modify the visit or its attribution.

## Database and live verification boundary

ST-05 uses the owner-reported complaint column from ST-03. No new schema or migration is required by the implementation. No application MySQL connection, live patient write, backend restart, cloud access, or incomplete-batch activity was performed. Before authenticated local integration, verify the backend's running profile, effective datasource catalog, Hibernate mode, and column on that target. Obtain separate approval for disposable live-write fixtures. ST-06 awaits a separate instruction.

## ST-05 implementation details

- The Reception success state retains the confirmed `visitId` and routes combined-role staff to the existing OPD Queue with that exact visit target. Reception-only staff receive no Nursing navigation or action.
- The Staff shell does not use patient name or queue position to select a Nursing encounter. The Nursing workspace resolves the server-confirmed visit context, then matches the returned visit and queue entry IDs.
- Waiting encounters require an explicit claim. Current claims open only when the server confirms both queue ownership and `ownedByCurrentNurse`. Another nurse's claim and handed-off/unavailable states remain non-editable.
- The refined intake retains the patient context, assigned Doctor, emergency state, claim state, and read-only original complaint in the active claim owner view.
- Vital fields remain empty for a new visit, preserve the existing ranges and BP consistency check, calculate BMI only from the current height and weight, and use the existing revision and signed snapshot workflow.
- Save & Send to Doctor is explicit and sequential: validate, confirm intent, save only if needed, verify the saved revision, reconcile server state when needed, hand off, verify the handoff receipt, refresh the queue and display the confirmed result.

## Exact frontend files

- `src/components/staff/NursingWorkspace.tsx`
- `src/components/staff/NursingWorkspace.css`
- `src/components/staff/nursingIntakeDraft.ts`
- `src/api/nursing.ts`
- `src/components/staff/ReceptionWorkspace.tsx`
- `src/components/staff/StaffShell.tsx`
- `src/components/staff/StaffPortal.css`
- `tests/browser/workspace-regression.cjs`

## Exact backend files

- `src/main/java/com/gbkhealthcare/patient/NursingController.java`
- `src/main/java/com/gbkhealthcare/patient/NursingService.java`
- `src/main/java/com/gbkhealthcare/patient/NursingEncounterContext.java`
- `src/test/java/com/gbkhealthcare/patient/NursingServiceTest.java`
- `src/test/java/com/gbkhealthcare/patient/NursingControllerSecurityTest.java`

## API contract

`GET /api/nursing/visits/{visitId}/intake-context` is additive and backward-compatible. It requires active `NURSE` access and returns only the exact visit/queue identity, status, current-claim ownership, owner-only original complaint, and an owner-only handoff receipt. The existing queue, claim, release, intake-history, intake-save and handoff endpoints are reused.

Complaint text is not returned to waiting encounters or encounters claimed by another nurse. A handed-off encounter may show state/receipt only according to the existing former-owner or check-in-owner rule. No Receipt or Directory response includes complaint text.

## Failure and recovery behavior

- Definitive authorization and validation failures stop without repeating a clinical mutation.
- Ambiguous save, claim, release or handoff outcomes reconcile with the visit-context endpoint and, where applicable, intake history or queue state before further action.
- A confirmed saved revision is retained if handoff fails. The UI retains the draft/history and permits a safe retry instead of claiming idempotency.
- Ambiguous handoff is reconciled without automatically retrying the handoff mutation.
- Duplicate-click and overlapping operation guards prevent concurrent Nursing writes.
- A handoff success refresh may fail without changing the confirmed handoff result.

The existing Nursing API does not guarantee idempotency for save or handoff; reload/session-loss recovery therefore remains limited to server reconciliation and in-memory uncertain-operation state.

## Verification

- Frontend lint passed.
- Frontend production build passed.
- All supported Node test files passed.
- Synthetic Chrome workspace regression passed; it reported 140 rendered views and no problems.
- Targeted `NursingServiceTest` and `NursingControllerSecurityTest` passed.
- Backend compilation passed.
- Frontend and backend `git diff --check` passed.

Synthetic captures include the Nursing queue and selected intake context at:

- `reports/autonomous-review/final/nursing-wide.png` (1920 x 1080)
- `reports/autonomous-review/final/nursing-desktop.png` (1440 x 900)
- `reports/autonomous-review/final/nursing-laptop.png` (1366 x 768)
- `reports/autonomous-review/final/nursing-tablet.png` (820 x 900)
- `reports/autonomous-review/final/nursing-mobile.png` (390 x 844)

The selected-intake equivalents are named `nursing-selected-intake-*` in the same directory.

The pre-phase baseline remains `reports/phase-2/baseline/nursing-desktop.png`; post-phase synthetic captures are the references above. Confirmation-dialog and failed-handoff states require a focused browser pass with mocked mutations and remain documented for live owner verification.

## Database impact

No database work was performed. No migration or SQL was executed. The ST-03 complaint column is read by the NURSE-only context and no schema change was added.

## Remaining limitations

- Live authenticated check-in-to-vitals navigation remains pending because the effective profile and test catalog were not verified.
- Live same-name and duplicate-visit edge coverage requires owner-approved disposable fixtures.
- The save/handoff API has no idempotency key; only server reconciliation may recover ambiguous outcomes.
- Live role revocation/session expiry and assistive-technology verification remain pending.
- No screenshot or browser action establishes live clinical state or MySQL schema compatibility.

## ST-05 final synthetic verification

Final verification ran with `tests/browser/st05-final-verification.cjs` using mocked browser responses and the existing production build.

Verified:

- New-patient Reception check-in confirmed visit ID `23` and the Continue to vitals action opened the exact matching Nursing encounter.
- The authorized claimant saw `Synthetic complaint: fever and headache since morning.` under `Patient-reported complaints`.
- The handoff dialog showed the patient, visit ID and assigned Doctor.
- A successful save revision was followed by one successful handoff and confirmed queue state.
- A 409 handoff failure retained the saved intake and displayed a safe retry in the confirmation dialog.
- An ambiguous 503 handoff response reconciled to the server-confirmed handed-off state and did not repeat the handoff mutation.
- Two confirm clicks produced one save POST and one handoff POST.
- A claim owned by staff ID `99` showed claimed-by-another status, without intake fields or complaint text.
- A Reception-only profile had no OPD Queue or Nursing capability.
- Synthetic 403 role revocation and 401 session expiry reached the Staff sign-in state.

Actual result details are recorded in [verification-results.json](reports/staff-phase-5/final/verification-results.json).

Final synthetic screenshots:

- [Selected patient intake](reports/staff-phase-5/final/selected-patient-intake-1440x900.png)
- [Patient-reported complaints](reports/staff-phase-5/final/patient-reported-complaints-1440x900.png)
- [Handoff confirmation](reports/staff-phase-5/final/handoff-confirmation-1440x900.png)
- [Successful handoff](reports/staff-phase-5/final/successful-handoff-1440x900.png)
- [Failed handoff](reports/staff-phase-5/final/failed-handoff-1440x900.png)
- [Failed-handoff safe retry](reports/staff-phase-5/final/failed-handoff-safe-retry-1440x900.png)
- [Mobile intake](reports/staff-phase-5/final/mobile-intake-390x844.png)

No source defect was identified by the final acceptance checks. The only implementation changes in this verification pass are the dedicated synthetic verifier and report updates.
