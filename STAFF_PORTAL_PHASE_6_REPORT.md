# GBK HealthCare Staff Portal - ST-06 Complete Patient Flow Board Integration

## Scope

ST-06 connects the existing A + C Staff Overview to a narrowly scoped, read-only Staff OPD operational projection. It does not alter clinical, billing or Doctor workflows.

## ST-06 task status

- ST-06-01: Domain-state audit complete.
- ST-06-02: Combined-role Staff OPD overview endpoint implemented.
- ST-06-03: IST clinic-date and exact today metrics implemented.
- ST-06-04: Three-role combined authorization implemented.
- ST-06-05: Existing headline cards now consume the authorized snapshot.
- ST-06-06: Existing four-lane Board consumes the server projection.
- ST-06-07: Board and Table use the same snapshot and visit identity.
- ST-06-08: Refresh, stale, loading, failure and authorization states are preserved.
- ST-06-09: Bounded reads; no database or schema change.
- ST-06-10: Synthetic and isolated verification complete.

## Authoritative domain-state mapping

- Nursing `WAITING` -> Intake / Waiting for nursing.
- Nursing `CLAIMED` -> Intake / Nursing intake claimed.
- Nursing `HANDED_OFF` with no usable Doctor queue entry -> reconciliation count, not a valid active lane.
- Doctor queue `WAITING` -> Waiting / Waiting for doctor.
- Doctor queue `CLAIMED`, `IN_CONSULTATION` or `ON_HOLD` -> Consultation.
- Doctor queue `ON_HOLD` remains Consultation / On hold.
- Doctor queue `CONSULTATION_SIGNED` with visit checkout pending -> Checkout.
- Visit `checkoutStatus = COMPLETE` -> Completed checkout metric and removed from active Board lanes.
- Visit `consultationStatus = SIGNED` plus `checkoutStatus = PENDING` -> Checkout / Pending checkout.
- Unknown or inconsistent records are not assigned a successful stage and increment reconciliation-required count.
- Draft consultation fields alone are not used to classify active consultation.

## Metric definitions

The clinic cohort uses `visitDate = current Asia/Kolkata date`.

- Today's visits: count unique `PatientVisit` rows with today's visit date.
- Waiting: count today's `DoctorQueueEntry` rows in `WAITING`.
- With doctor: count today's `DoctorQueueEntry` rows in `CLAIMED`, `IN_CONSULTATION` or `ON_HOLD`.
- Completed: count today's visits with `checkoutStatus = COMPLETE`.

Signed but checkout-pending visits are not completed. Cancelled encounters are not inferred or invented because no separate supported Staff projection enum is authoritative. Legacy or inconsistent status combinations are excluded or reconciled truthfully.

## API contract

`GET /api/staff/opd/overview`

Requires Staff JWT scope and active Staff account with active `RECEPTION`, `NURSE` and `CHECKOUT` roles.

Response fields:

- `snapshot.clinicDate`
- `snapshot.timezone`
- `snapshot.snapshotTimestamp`
- `snapshot.authorizedScope`
- `snapshot.pagination`
- `summary.todaysVisits`
- `summary.waitingForDoctor`
- `summary.withDoctor`
- `summary.completedCheckout`
- `flow.intake`
- `flow.waiting`
- `flow.consultation`
- `flow.checkout`
- `reconciliationRequiredCount`

Each flow item contains only visit ID, patient ID, patient name, visit date, assigned Doctor name, stage, status, emergency priority, check-in timestamp, waiting timestamp and authorized next-action capability.

The response is `no-store` and exposes no complaints, vitals, diagnoses, notes, prescriptions or financial details.

## Authorization matrix

- Combined RECEPTION + NURSE + CHECKOUT: unified projection.
- Reception-only: no unified projection; existing Reception capabilities remain.
- Nursing-only: no unified projection; existing Nursing capabilities remain.
- Checkout-only: no unified projection; existing Checkout capabilities remain.
- Partial combinations: no complete cross-stage projection.
- Disabled or inactive staff: unauthorized.
- Revoked role or expired session: no protected overview data.

## Exact frontend files changed

- `src/api/staffOpd.ts`
- `src/components/staff/StaffOverview.tsx`
- `src/components/staff/staffOverviewData.ts`
- `tests/staffOverviewData.test.mjs`
- `tests/browser/workspace-regression.cjs`

## Exact backend files changed

- `src/main/java/com/gbkhealthcare/patient/StaffOpdOverviewController.java`
- `src/main/java/com/gbkhealthcare/patient/StaffOpdOverviewService.java`
- `src/main/java/com/gbkhealthcare/patient/StaffOpdOverviewResponse.java`
- `src/main/java/com/gbkhealthcare/patient/PatientVisitRepository.java`
- `src/main/java/com/gbkhealthcare/patient/NursingQueueEntryRepository.java`
- `src/main/java/com/gbkhealthcare/patient/DoctorQueueEntryRepository.java`
- `src/test/java/com/gbkhealthcare/patient/StaffOpdOverviewServiceTest.java`
- `src/test/java/com/gbkhealthcare/patient/StaffOpdOverviewControllerSecurityTest.java`

## Board and Table

Board and Table use the same authorized response. Each visit is keyed by `visitId`, prevents duplicate visit cards and cannot appear in more than one lane. Older visit dates are displayed with the visit ID. Waiting and Consultation provide status only. Intake opens OPD Queue. Checkout opens Billing.

Lane retrieval is bounded to 200 records per repository source. The snapshot marks `truncated` and `hasMore` if a source has additional rows. Summary totals are independent of the bounded lane data.

## Verification

- Frontend lint passed.
- Frontend production build passed.
- All supported frontend Node test files passed.
- Synthetic Chrome workspace regression passed with 165 rendered views and no reported problems.
- Focused backend service tests: 3 passed.
- Focused backend controller security test: 1 passed.
- Backend compilation passed.
- Frontend and backend `git diff --check` passed.

Synthetic captures are under `reports/staff-phase-6/final/`, including Board and Table at 1920 x 1080, 1440 x 900, 1366 x 768, 820 x 900 and 390 x 844.

Representative populated captures:

- [Board at 1920 x 1080](reports/staff-phase-6/final/staff-overview-wide.png)
- [Board at 1440 x 900](reports/staff-phase-6/final/staff-overview-desktop.png)
- [Board at 1366 x 768](reports/staff-phase-6/final/staff-overview-laptop.png)
- [Board at 820 x 900](reports/staff-phase-6/final/staff-overview-tablet.png)
- [Board at 390 x 844](reports/staff-phase-6/final/staff-overview-mobile.png)
- [Table at 1440 x 900](reports/staff-phase-6/final/staff-overview-table-desktop.png)

## Database impact

No database connection or SQL execution occurred. No migration or schema change was authorized or applied. Existing repository indexes were reused for state/date and queue reads. No live patient data was modified.

## Known limitations

- Live MySQL compatibility, deployed complaint-column compatibility and runtime profile selection remain unverified.
- The synthetic matrix does not establish live authorization or write-state transitions.
- A 200-record source limit requires visible truncation handling and owner-approved progressive loading before silent larger-clinic coverage can be claimed.
- On-hold is represented as Consultation / On hold.
- Duplicate or inconsistent relationships increment reconciliation-required count rather than being repaired or guessed.
- Live ST-03 and ST-05 integration verification remains pending.

## Approved UX restoration

The OPD Queue route was restored from the old Nursing-only rendering to the existing A + C patient-flow experience:

- Four lanes: Intake, Waiting for Doctor, Consultation and Checkout.
- Board and Table views use the same ST-06 operational snapshot.
- Intake opens the existing claim, vitals, save and handoff workflow in place.
- Waiting and Consultation rows are operational-status cards.
- Checkout rows open the existing Billing workspace.
- Partial-role accounts receive only actions backed by their existing role.

Owner approval captures are in `reports/staff-phase-6/opd-ux-restored/`:

- `opd-board-desktop-1440x900.png`
- `opd-board-mobile-390x844.png`
- `opd-table-desktop-1440x900.png`
- `opd-table-mobile-390x844.png`
- `opd-intake-desktop-1440x900.png`
- `opd-intake-mobile-390x844.png`
