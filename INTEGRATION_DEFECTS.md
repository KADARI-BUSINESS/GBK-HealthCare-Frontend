# Integration defects

## 001 — Today's Visits opens an assigned encounter as 404

**Status:** Fixed in source. Offline verification completed as recorded below. Deploying the compiled change to the local service and authenticating for the original read remain pending.

### Request trace and root cause

1. `TodaysVisits.tsx` loads `GET /api/visits/today` through the Doctor `authenticatedFetch` wrapper and renders rows with distinct visit and patient IDs. The details button uses the selected row's visit ID.
2. `PatientVisitController.getTodaysVisits` resolves an enabled, approved Doctor from the authenticated identity. `PatientVisitService` queries `PatientVisitRepository.findVisitSummariesForDoctorOnDate`, projecting `v.id` before `p.id`, filtering by the assigned Doctor and the IST visit date.
3. `GET /api/visits/{visitId}` is implemented. The controller resolves the same type of Doctor and calls `getVisitByIdForDoctor`. That uses the visit primary key in `patient_visits`. The old authorization accepted only the owner of the related patient record. Reception sets the visit's assigned Doctor, which can differ from patient ownership. Thus an encounter can appear in the list and still fail the legacy ownership-only detail check. The controller intentionally returns the same 404 for a missing or out-of-scope visit.
4. No list or detail filter requires signed or complete clinical data. A separate response mismatch existed: the detail DTO includes visit and patient IDs but omits patient name. The old UI expected a name in the detail payload.

The source mismatch is reproducible with synthetic visits. The exact live row, ownership and status were not independently verified. The running port-5000 process referenced `target/classes` and started after the inspected pre-fix classes were written. That is consistent with a compiled route being present, but does not prove the exact loaded bytecode or handler that produced the reported 404. Command-line, JVM-property and available startup-log checks could not corroborate the effective `opd-test` profile and `gbk_healthcare_opd_test` schema for that process. No database or authenticated patient-data reads were performed.

### Fix and boundaries

- `PatientVisitService.java` permits the exact visit's assigned Doctor or its existing patient owner. Assignment to one visit does not grant access to another visit. Missing and unrelated visits retain their 404 behavior. Follow-up writes, roles, endpoints and DTOs are unchanged.
- `TodaysVisits.tsx` checks both returned IDs before using the clinical details. It uses the already-authorized list row for the display name, retains sparse clinical responses, and preserves stale-request protection and visible errors.
- `PatientVisitServiceTest.java` covers owned legacy visits, exact assignment on a different owner's visit, an ownerless newly checked-in visit with missing clinical information, unrelated and nonexistent visits, controller 404 mapping, and the existing legacy follow-up write restriction.
- `tests/browser/workspace-regression.cjs` tests list-to-details navigation, identifiers, partial DTOs, out-of-order responses, mismatched identities and visible 404 errors with synthetic fixtures.

### Focused cross-module source audit

| Surface | Mapping and identity checks |
| --- | --- |
| Doctor dashboard | `/api/dashboard/stats` and `/activity` have corresponding controllers. Today's metric and list use Doctor assignment and IST date. Consultation preview uses the authorized Doctor OPD queue. |
| Patient Records and Visit History | `/api/patients/paged`, `/{id}`, CSV and `/api/patients/{patientId}/visits` map to the patient/visit controllers. Assigned-only history is scoped to assigned visits. Activity visit deep links also use the corrected detail endpoint and then resolve its returned patient ID. |
| Consultation Queue | `/api/doctor-opd/queue` and its consultation, intake, history and order paths use the Doctor queue entry ID. The service controls assignment and workflow state. |
| Reception | Directory/search, Doctors, check-ins, queue summary and lifecycle routes use `/api/reception`. Follow-up actions use follow-up IDs; confirmed check-ins carry a visit ID. |
| Nursing | `/api/nursing/queue` and claim, release, draft and handoff routes use Nursing queue entry IDs and staff authorization. |
| Billing and Checkout | `/api/billing` distinguishes encounter visit IDs from invoice and payment IDs. Payment and refund routes use the idempotency header. |
| Follow-ups | Doctor list/lifecycle routes and Reception-specific routes have separate controller mappings and use follow-up IDs for lifecycle actions. The legacy visit follow-up write remains owner-only. |
| Admin | Staff, Doctor and billing routes match the corresponding controller prefixes and use entity-specific IDs. |

No further endpoint or identifier defect was confirmed in these reviewed paths. This was a source-level audit. It does not establish authenticated live behavior or verify persisted records.

### Local deployment and retest

A **backend restart or normal redeploy of the rebuilt local service is required**. The current service was left running. After the effective profile and selected datasource catalog are verified, use an authorized Doctor session to reload Today's Visits, open the reported visit, and verify the displayed patient ID agrees with the list. A different Doctor's unrelated visit must retain the same 404 as a nonexistent visit. Use read-only checks. No writes, migrations, production requests, commits or pushes were performed. The incomplete eight-visit batch was left untouched.

### Verification results

- Frontend lint and production build passed. Build used a process-scoped localhost API override. All 31 frontend Node tests passed.
- The [synthetic Chrome regression](reports/autonomous-review/visit-details/visit-detail-regression.json) passed all six assertions. Reproduce with `node tests/browser/workspace-regression.cjs visit-details` after building for loopback.
- Offline Maven compiled main and test sources and passed 103 targeted tests covering Doctor, patient records, Reception, Nursing, Checkout and Admin Staff. Database-backed suites were outside this run.
- Git diff checks passed in both repositories. Existing uncommitted work was preserved.

## Doctor portal follow-on

The Doctor redesign integrated Today's Visits under Consultations and separated activity deep-link visit IDs from patient IDs. It also corrected raw elapsed duration on Doctor queue rows, removed wait display from signed rows, and changed prescription date defaults from UTC to the IST calendar. Distinct exam fields are covered by the draft mapping regression. Effective runtime profile/schema and the original authenticated visit retest remain unverified. See [the Doctor portal report](DOCTOR_PORTAL_FINAL_REPORT.md).
