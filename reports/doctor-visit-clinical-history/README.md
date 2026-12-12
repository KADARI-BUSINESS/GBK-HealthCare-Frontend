# Doctor visit clinical history

## Root cause and data flow

The code confirms a retrieval gap. Nursing saves append-only revisions to `nursing_intake_records`. The nursing queue entry links them to exactly one `patient_visits` row through `patient_visit_id`. Handoff creates a separate signed `HANDED_OFF` revision. Doctor sign and checkout update the linked visit and its lifecycle while leaving that nursing snapshot intact. The old `GET /api/patients/{patientId}/visits` mapper serialized only the legacy visit measurements. It never selected the handoff or returned the separate complaint, assessment, Doctor notes, or checkout status. The Doctor React page consumes the endpoint with `authenticatedFetch` and a response guard. This flow does not use RTK Query.

The database configuration source names the loopback `gbk_healthcare_opd_test` schema. The shell had no `LOCAL_DB_PASSWORD` for an authorized connection. No MySQL query, live authentication, server restart, migration or write was attempted. The actual two reported encounters, their associations, timestamps, and persistence remain unverified. The schema investigation used source entities, repositories, and isolated H2 verification with synthetic records.

## Read path and clinical integrity

- The existing history list response now includes a nested `clinicalHistory` projection. Existing top-level legacy fields stay intact. Single-visit and mutation DTOs keep their existing payload shape.
- The backend resolves existing Doctor ownership and assignment rules before loading clinical information. Batched queries operate only on the authorized visit IDs. The greatest `HANDED_OFF` revision from that exact visit is selected. Draft-only intake presence is indicated without exposing draft measurements. The prescription and investigation reads remain clinician-scoped. Prescription items are eagerly fetched in the history query. Only checkout status is returned through this pathway.
- The UI uses the signed snapshot for both cards and trends. It shows the recorded time in clinic time, the revision, and the available staff display name. Without a signed snapshot, legacy measurements are shown with their existing Fahrenheit interpretation. Individual unavailable fields stay empty. Missing API data, pending handoff, verified absence, and failed requests have distinct messages.
- Existing visit history and treatment fields remain available. The expanded visit shows the original complaint, assessment, Doctor notes, status, allergies, reconciliation and Nursing notes when recorded. It also displays signed prescription revisions and investigation orders returned for the encounter. Follow-up history uses its existing authorized endpoint. There is no per-visit pain score or blood glucose field in the inspected intake contract. No historical data was inferred or backfilled.

## Synthetic browser evidence

| Viewport | Before | After |
| --- | --- | --- |
| Desktop | [Legacy history](before/visit-vitals-before-desktop.png) | [Recorded Vital Signs](after/visit-vitals-after-desktop.png) |
| Mobile | [Legacy history](before/visit-vitals-before-mobile.png) | [Recorded Vital Signs](after/visit-vitals-after-mobile.png) |

The captures use synthetic records. The browser matrix also saved wide desktop, large desktop, laptop and tablet views. It exercised different measurements on two visits, incomplete measurements, the legacy empty state, consultation and checkout status, and API failure and retry. [Viewport results](after/history-verification.json)

## Modified files

- Backend: `PatientVisitController.java`, `PatientVisitHistoryService.java`, `NursingIntakeRecordRepository.java`, `PrescriptionRepository.java`, `InvestigationOrderRepository.java`, `PatientVisitServiceTest.java`, and `DoctorQueueEntryRepositoryTest.java`.
- Frontend: `PatientRecords.tsx`, `PatientHistoryWorkspace.tsx`, `VisitClinicalHistory.tsx`, `VisitClinicalHistory.css`, `visitHistoryData.ts`, `tests/browser/workspace-regression.cjs`, and `DEVELOPMENT_STATUS.md`.

TypeScript, ESLint, all 47 frontend tests, and the Vite production build passed. The build retains its model-viewer chunk-size advisory. Maven passed 92 targeted backend tests, including the explicit H2 in-memory regression for revision choice, visit-scoped readings, draft-only encounters, completed checkout, and access denial. Existing Nursing, Doctor OPD, clinical orders, checkout, follow-up, and visit-access suites were included. Real MySQL end-to-end validation remains pending.
