# GBK HealthCare Staff Portal — ST-03

**Status:** ST-03 implementation and isolated verification are complete. Owner verification and any live integration remain pending.

Frontend branch: `feature/portal-ui`. Backend branch: `feature/backend`. ST-03 preserves the approved A + C application shell and Overview.

## Interrupted implementation continuation — 6 December 2026

### Existing implementation findings

The interrupted worktree already contains the ST-03 frontend and backend implementation: optional patient-reported complaint capture for both check-in paths; a staff-scoped receipt lookup and UUID-only same-tab recovery; same-page exact-payload retry; the insert-only `patient_reported_complaints` mapping and check-in attribution; normalized complaint comparison for idempotent replay; and role-guarded receipt responses that do not return complaint text. Doctor consultation continues to update the separate `chiefComplaints` field. The Reception receipt flow and approved A + C design were left unchanged.

The standalone H2 test already had the isolated naming correction in its Hibernate registry: `CamelCaseToUnderscoresNamingStrategy` is configured only for that in-memory test. The Spring Boot datasource and production naming configuration were not changed.

### H2 failure root cause

The persistence test builds Hibernate metadata directly rather than through Spring Boot, so it does not automatically inherit Boot's snake_case physical naming strategy. Reproducing the mismatch without that strategy raised `SchemaManagementException` while creating `idx_patient_visits_assigned_doctor_date`: `create index ... (assigned_doctor_id, visit_date)` failed with H2 `Column "VISIT_DATE" not found`. The manually bootstrapped Hibernate mapping inferred `visitDate`, while the entity's declared index uses `visit_date`.

The isolated registry applies `org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy`, matching the application's naming behavior in this H2 test. With the test-only setting restored, it passed against `jdbc:h2:mem:st03-complaint-isolation` with `create-drop`. No production naming convention or datasource setting was changed.

### Continuation changes and verification

Copilot added explicit registration replay coverage for a matching normalized complaint and a changed-complaint conflict, then reran the focused checks. No production application source needed a further ST-03 change.

| Verification | Result |
| --- | --- |
| Frontend targeted Node tests (`receptionCheckInAttempt` and `staffOverviewData`) | 10 passed; includes same-key exact retry and storage containing only the UUID |
| Frontend lint | Passed |
| Frontend production build (`tsc -b && vite build`) | Passed |
| Backend focused Maven tests (`PatientReportedComplaintsPersistenceTest`, `ReceptionServiceTest`, `ReceptionControllerSecurityTest`, `DoctorOpdServiceTest`) | 50 passed; includes isolated H2 persistence/update, new and existing patient writes, same-key equivalence/conflicts, receipt access and Doctor consultation regression |
| Backend compilation (`mvn -o -DskipTests compile`) | Passed |
| Synthetic browser verification | The existing desktop/mobile checks documented below were not rerun in this continuation. |

### Continuation files and boundaries

Copilot changed exactly these files in the continuation:

- `C:\Projects\GBK-HealthCare\GBK-HealthCare-Backend-Starter\GBK-HealthCare-Backend\src\test\java\com\gbkhealthcare\patient\ReceptionServiceTest.java`
- `C:\Projects\GBK-HealthCare\frontend\STAFF_PORTAL_PHASE_3_REPORT.md`
- `C:\Projects\GBK-HealthCare\frontend\STAFF_PORTAL_IMPLEMENTATION_PLAN.md`
- `C:\Projects\GBK-HealthCare\frontend\DEVELOPMENT_STATUS.md`

No MySQL connection, migration, live record change, backend restart, cloud access, or schema operation was performed. The owner's nullable `TEXT` column and its reported verification remain owner-supplied; the original migration target and effective running backend catalog/profile remain unverified. H2 verifies ORM behavior only, not the deployed MySQL schema. ST-03 is complete for implementation and isolated validation and is waiting for owner verification; ST-04 remains out of scope.

## Task status

| Task | Outcome |
| --- | --- |
| ST-03-01 | Reviewed both worktrees, request handling, visit persistence, audit models and Doctor updates. |
| ST-03-02 | Refined search results, added explicit retry, and made the existing Nursing counts a compact secondary section. |
| ST-03-03 | Reused the existing drawer with read-only demographics for existing patients, existing required fields for new patients, and the duplicate-mobile warning. |
| ST-03-04 | Preserved the approved Doctor selector, eligible follow-up selection, emergency priority and validation. |
| ST-03-05 | Implemented optional patient-reported complaints using the dedicated nullable visit column reported by the owner. |
| ST-03-06 | Added an owner-scoped receipt lookup using the existing request UUID. |
| ST-03-07 | Added same-tab reload recovery using an opaque UUID and retained same-page replay with the original payload. |
| ST-03-08 | Confirmation shows the patient, confirmed visit number, assigned Doctor and returned queue state. Eligible users can continue to the existing OPD Queue. |
| ST-03-09 | Frontend, isolated backend and synthetic desktop/mobile verification passed for check-in, complaints and recovery. |
| ST-03-10 | Recorded owner-reported schema evidence and runtime verification limits. ST-04 awaits a separate owner instruction. |

## Receipt API and recovery

`POST /api/reception/check-ins/receipt` accepts `{ "requestKey": "<UUID>" }`. It is a read-only operation. Sending the UUID in the body avoids placing it in URLs. The endpoint requires an active Staff account with RECEPTION permission and checks the persisted check-in actor. A confirmed response returns `patientName`, `visitId`, `visitNumber`, `assignedDoctorName`, and the current `nursingQueueStatus` with `Cache-Control: no-store`. Missing records, other staff members' keys, and visits without a queue entry share the same unconfirmed response. The receipt response and lookup contract remain unchanged. The check-in request now accepts the optional complaint field described below.

The browser writes the opaque UUID to a staff-ID-scoped session storage slot before the check-in request. Exact-payload retry remains in memory while the drawer is open. Reload in the same tab allows a receipt lookup under the same authorized identity. A confirmed response clears the UUID. A definitive first-attempt rejection also clears it. An uncertain response, including an initial conflict, retains it. A lookup that cannot confirm the outcome keeps new check-ins blocked in that Reception workspace and provides a reference for reconciliation by the clinic administrator. It never initiates another write.

The stored value contains no name, mobile number, complaint or payload. Other Staff accounts use separate slots. A revoked role loses access to the Reception UI and the endpoint rechecks ownership and role. If session storage is unavailable, same-page replay is still available. Recovery after tab or browser closure, or loss of access to the original identity, is outside the verified recovery boundary.

Continue to vitals is available only for staff with active NURSE access and a visit that has not been handed off. It opens the existing OPD Queue and leaves claim, intake, and handoff actions to that workflow.

## Complaint persistence and attribution

The existing Reception drawer accepts optional `patientReportedComplaints` for both patient paths. It displays a counter and helper text and uses the existing unsaved-changes warning. The request has one additive optional property. Client and server enforce a maximum of 1,000 UTF-16 code units before normalization, trim browser-compatible edge whitespace, and treat omitted or blank text as null. Server length validation rejects oversized input with 400 and validates a boolean so the rejected complaint text is excluded from Spring validation diagnostics.

Reception creates the visit and writes the normalized text using the existing transaction. `PatientVisit.patientReportedComplaints` maps to nullable `patient_reported_complaints TEXT` with `updatable=false`. Reception is the only application writer. The original actor and creation time come from the authenticated Staff ID and check-in timestamp. Both attribution columns are insert-only in the JPA mapping. Application write paths and native/repository SQL were reviewed for updates to this field or attribution. The original complaint stays separate from the Patient master record, Doctor chief complaints, and Nursing notes. The mapping excludes complaint text from existing entity JSON. The API responses and role checks are unchanged.

A replay compares normalized complaint text as well as the existing request fields. Same key and same normalized complaint allow replay when the rest of the request matches. A different complaint conflicts. The full payload stays in memory for exact retry. Same-tab recovery continues to store only the opaque request UUID and can confirm an existing visit without resending complaint text. The legacy new-patient replay comparisons remain in place.

A later approved integration can expose the original statement as a distinct labeled field on an encounter-scoped clinical response. It should use the existing assigned-Doctor or Nursing claim authorization, with provenance from the original check-in actor and time, and keep the statement read-only. ST-03 adds no clinical API access or automatic intake or handoff.

## Completion verification

- Frontend lint, all 38 Node tests, the production build with a local API override, and both Git diff checks passed.
- Synthetic Chrome checks at 1440 x 900 and 390 x 844 verified both patient paths, optional input, trimming, the counter, length validation, keyboard and discard behavior, the request payload, same-key exact retry, UUID-only reload recovery, confirmation, and Continue to vitals. Staff role, navigation and draft-guard regressions passed.
- Offline backend compilation and 51 targeted tests passed across the Reception service and security slices, Doctor OPD regression, follow-up lifecycle, and complaint mapping tests. They cover both patient sources, omitted and blank values, length and permission checks, response minimization, replay mismatch, simulated rollback and existing receipt flows.
- The ORM test uses an explicitly constructed in-memory H2 datasource. It verifies the JDBC URL before creating the test schema and checks that a clinical update preserves the complaint, actor and timestamp. It does not load the application MySQL datasource.
- The owner reported manually adding the nullable `TEXT` column with `utf8mb4_bin` collation, 25 total visits, zero populated complaint values and zero migration warnings. The target catalog, pre-migration backup, running application profile, effective JDBC catalog and Hibernate mode have not been independently verified. See the [database verification report](ST03_DATABASE_VERIFICATION_REPORT.md).

### Complaint completion captures

| View | Desktop | Mobile |
| --- | --- | --- |
| Existing patient | [Desktop](reports/staff-phase-3/complaints-existing-desktop.png) | [Mobile](reports/staff-phase-3/complaints-existing-mobile.png) |
| New patient | [Desktop](reports/staff-phase-3/complaints-new-desktop.png) | [Mobile](reports/staff-phase-3/complaints-new-mobile.png) |
| Confirmation | [Desktop](reports/staff-phase-3/complaints-confirmation-desktop.png) | [Mobile](reports/staff-phase-3/complaints-confirmation-mobile.png) |
| Unconfirmed receipt | [Desktop](reports/staff-phase-3/complaints-unconfirmed-receipt-desktop.png) | [Mobile](reports/staff-phase-3/complaints-unconfirmed-receipt-mobile.png) |
| Character limit | [Desktop](reports/staff-phase-3/complaints-limit-desktop.png) | |

### Files changed in complaint completion

- Frontend: `src/api/reception.ts`, `src/components/staff/ReceptionCheckInDrawer.tsx`, `src/components/staff/ReceptionWorkspace.css`, and `tests/receptionCheckInAttempt.test.mjs`.
- Backend production: `src/main/java/com/gbkhealthcare/patient/PatientVisit.java`, `ReceptionCheckInRequest.java` and `ReceptionService.java` in the same package.
- Backend tests: `src/test/java/com/gbkhealthcare/patient/ReceptionServiceTest.java`, `ReceptionControllerSecurityTest.java`, and new `PatientReportedComplaintsPersistenceTest.java` in the same package.
- Updated this report, `STAFF_PORTAL_IMPLEMENTATION_PLAN.md`, `DEVELOPMENT_STATUS.md`, and `ST03_DATABASE_VERIFICATION_REPORT.md`. Added nine synthetic PNGs with the `complaints-` prefix under `reports/staff-phase-3/`.

## Earlier check-in and receipt verification

- Frontend lint, all 37 Node tests, the production build and both Git diff checks passed.
- Offline backend compilation and 28 tests passed in `ReceptionServiceTest`, `ReceptionControllerSecurityTest` and `PatientFollowUpLifecycleStateTest`. These use mocks, a web slice, or pure state checks. They covered receipt ownership, permission denial, minimal response, missing and incomplete records, same-key replay, conflict handling, simulated rollback and follow-up regression.
- Synthetic Chrome checks at 1440 × 900 and 390 × 844 exercised search and retry, existing and new check-ins, duplicate-mobile warning, Doctor and follow-up selection, priority, duplicate submit protection, success, Nursing permission, and recovery after a reload. An unconfirmed lookup retained the UUID and produced no new write. The earlier Staff role and navigation fixtures also passed, including Nursing and Billing draft protection and same-page replay.
- No database-backed tests ran. The active test database was outside scope, and the deployed uniqueness constraint and concurrent database enforcement were not reverified. Complaint persistence and attribution tests remain blocked on the storage decision.

## Earlier check-in and receipt captures

These synthetic captures are from the earlier check-in and receipt phase.

| View | Desktop | Mobile |
| --- | --- | --- |
| Check-in before | [Desktop](reports/staff-phase-3/before-check-in-desktop.png) | [Mobile](reports/staff-phase-3/before-check-in-mobile.png) |
| Check-in after | [Desktop](reports/staff-phase-3/after-check-in-desktop.png) | [Mobile](reports/staff-phase-3/after-check-in-mobile.png) |
| Existing patient selection | [Desktop](reports/staff-phase-3/existing-patient-desktop.png) | [Mobile](reports/staff-phase-3/existing-patient-mobile.png) |
| New patient drawer before | [Desktop](reports/staff-phase-3/before-new-patient-desktop.png) | [Mobile](reports/staff-phase-3/before-new-patient-mobile.png) |
| New patient drawer after | [Desktop](reports/staff-phase-3/after-new-patient-desktop.png) | [Mobile](reports/staff-phase-3/after-new-patient-mobile.png) |
| Visit details | [Desktop](reports/staff-phase-3/visit-details-desktop.png) | [Mobile](reports/staff-phase-3/visit-details-mobile.png) |
| Confirmation | [Desktop](reports/staff-phase-3/confirmation-desktop.png) | [Mobile](reports/staff-phase-3/confirmation-mobile.png) |
| Unconfirmed receipt | [Desktop](reports/staff-phase-3/unconfirmed-receipt-desktop.png) | [Mobile](reports/staff-phase-3/unconfirmed-receipt-mobile.png) |
| Recovered receipt | [Desktop](reports/staff-phase-3/recovered-receipt-desktop.png) | [Mobile](reports/staff-phase-3/recovered-receipt-mobile.png) |

## Earlier check-in and receipt files

- Frontend: `src/api/reception.ts`, `src/api/receptionCheckInAttempt.ts`, `src/components/staff/ReceptionCheckInDrawer.tsx`, `src/components/staff/ReceptionWorkspace.tsx`, `src/components/staff/ReceptionWorkspace.css`, `src/components/staff/ReceptionRecentCheckIns.tsx`, `src/components/staff/recentCheckInHistory.ts`, `src/components/staff/StaffShell.tsx`, and `tests/receptionCheckInAttempt.test.mjs`.
- Backend: `src/main/java/com/gbkhealthcare/patient/ReceptionController.java`, `ReceptionService.java`, and new `ReceptionCheckInReceipt.java` in the same package. Updated `src/test/java/com/gbkhealthcare/patient/ReceptionControllerSecurityTest.java` and `ReceptionServiceTest.java`.
- Documentation and artifacts: `STAFF_PORTAL_PHASE_3_REPORT.md`, `STAFF_PORTAL_IMPLEMENTATION_PLAN.md`, `DEVELOPMENT_STATUS.md`, and the 18 PNGs under `reports/staff-phase-3/`.

The completion work performed no MySQL connection, migration, historical backfill, live write, deployment, or backend restart. The new mapping requires the column in every deployment target. Verify the column and effective runtime profile, datasource catalog and Hibernate mode before an authenticated integration check. Live write tests require separate approval. ST-04 awaits a separate instruction.
