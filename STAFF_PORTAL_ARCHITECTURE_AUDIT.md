# GBK HealthCare Staff Portal — Architecture Audit

**Phase:** 0 — read-only audit  
**Audit date:** 2026-12-06  
**Frontend:** `C:\Projects\GBK-HealthCare\frontend`  
**Backend:** `C:\Projects\GBK-HealthCare\GBK-HealthCare-Backend-Starter\GBK-HealthCare-Backend`

## Scope and evidence

This audit is based on static source, current working-tree files, tests, entity mappings, and SQL scripts. The frontend and backend working trees both had pre-existing uncommitted changes when reviewed. The relevant backend Reception, Nursing, Billing, authentication, and test files are themselves changed or untracked in that tree; findings describe the checked-out working copy, not a clean commit. No source was changed, no tests or builds were run, and no database connection, SQL statement, migration, cloud service, or production infrastructure was used.

The local `opd-test` target and schema are documented, but the effective profile and the running process's selected database were not proven. Database findings below are therefore from mappings and review/draft scripts only, not from an actual database.

## Current architecture

`src/PortalRouter.tsx` dispatches `/staff/*` to the lazy-loaded `StaffApp`; the portal is separate from `/admin/*`, the Doctor portal, and the root portal selector. `StaffApp.tsx` restores a Staff session, loads `/api/staff/me`, and offers one workspace switcher containing only active roles returned for that account: `RECEPTION`, `NURSE`, and `CHECKOUT`. It renders a separate Reception, Nursing, or Billing workspace. Reception has its own Overview, Patient Directory, and Follow-ups sub-navigation; Nursing and Checkout have single workspaces. This is a role-aware portal, not yet a unified task navigation.

### Confirmed reusable functionality

| Capability | Existing implementation and evidence |
|---|---|
| Staff authentication and role selection | `src/components/staff/StaffApp.tsx`; `src/auth/staffSession.ts`; backend `auth/StaffAuthController`, `StaffProfileController`, and `StaffAccessService`. Session/profile are revalidated and the UI only offers returned roles. API authorization remains on the backend. |
| Existing/new patient lookup and check-in | `src/components/staff/ReceptionWorkspace.tsx`, `ReceptionCheckInDrawer.tsx`, `src/api/reception.ts`, and `src/api/receptionCheckInAttempt.ts`. Supports capped patient search, directory selection, demographics for a new patient, doctor assignment, new/follow-up encounter type, emergency priority, duplicate-mobile warning, and retrying an ambiguous request with the original payload/key. |
| Reception queue and directory | Reception Overview reads server-side queue counts; Patient Directory supports server-paged search/sorting and displays the server's total. Files: `ReceptionWorkspace.tsx`, `ReceptionPatientDirectory.tsx`, `receptionQueueRefresh.ts`, `receptionDirectoryQuery.ts`. |
| Nursing intake and handoff | `src/components/staff/NursingWorkspace.tsx` and `src/api/nursing.ts`. Claim/release, saved intake history, vitals, allergies, medication reconciliation, nursing notes, BMI display, unsaved-draft guard, and deliberate handoff already exist. |
| Checkout and payment | `src/components/staff/BillingWorkspace.tsx`, `src/api/billing.ts`, `src/api/billingIdempotency.ts`, and `BillingReceiptPrint.css`. Checkout queue, service-priced invoice, payment, adjustment, refund, receipt, and checkout completion use backend responses and retry keys. |
| Reception follow-up lifecycle | `ReceptionFollowUps.tsx`, `ReceptionFollowUpActionDialog.tsx`, and `receptionFollowUpRules.ts`. Lists/filter statuses, check-in, cancel, and mark missed. |
| Loading/error/retry/focus safeguards | Existing workspace state machines display loading, unavailable/error, empty, and success states; directory and Nursing/Checkout expose refresh/retry; check-in guards duplicates/ambiguous completion; Nursing protects unsaved intake; Billing scopes invoice reads to selection and warns before losing unsaved entries. Native dialog/focus handling is present in the Reception drawer. |

### Current API dependencies

| Frontend client | Backend surface |
|---|---|
| `src/api/reception.ts` | `/api/reception/patients`, `/patients/directory`, `/doctors`, `/patients/{id}/scheduled-follow-ups`, `/queue-summary`, `/follow-ups`, `/follow-ups/{id}/cancel`, `/follow-ups/{id}/missed`, `/check-ins`. |
| `src/api/nursing.ts` | `/api/nursing/queue`, `/queue/{id}/claim`, `/release`, `/intakes` (GET/POST), `/audit`, `/handoff`. |
| `src/api/billing.ts` | `/api/billing/services`, `/outstanding`, `/checkout-queue`, encounter invoices, invoice issue/void/payment/refund/adjustment/audit, and complete-checkout. |
| `src/auth/staffSession.ts` | `/api/auth/staff/*` session endpoints and `/api/staff/me`; credentials/session scopes remain separate from Doctor and Admin flows. |

The role endpoints above are not interchangeable. `SecurityConfig` gates Reception, Nursing and Billing by Staff scope and their controllers/services require the corresponding active role. Other `/api/**` endpoints, including Doctor OPD and the existing Doctor follow-up scheduling endpoints, are Doctor-scope routes.

## Screen inventory and redundancy

* **Confirmed screens:** Reception Overview, Patient Directory, Reception Follow-ups, Nursing Intake queue/workspace, and Billing/Checkout.
* **Not duplicates:** the Overview search is a short patient-to-check-in path; the Directory is a paginated, sortable census. They overlap in search but serve different tasks. Keep both entry points, sharing query conventions/components where helpful rather than cloning screens.
* **Common action already reused:** one Reception check-in drawer is opened from Overview search, Directory, and follow-up check-in; retain it as the single Reception entry point.
* **No standalone Staff OPD Queue exists.** Nursing sees the waiting/claimed nursing queue and Checkout sees signed encounters awaiting checkout. Staff do not have a safe, role-authorized view that follows an encounter through the Doctor queue and full OPD lifecycle. Doctor queue endpoints cannot be repurposed as Staff endpoints.
* **No Staff follow-up scheduling/rescheduling screen exists.** Reception can review lifecycle and record cancel/missed reasons; the current schedule/reschedule API belongs to Doctor scope.
* **Registration distinction:** the new-patient check-in path already creates a patient and first visit together. Do not add a separate Staff registration screen that creates a patient without a visit unless a separately approved business workflow requires it. `PatientRegistration.tsx` is not the Reception workflow and should not be pulled into Staff uncritically.
* `src/App.tsx` is Doctor portal code, not the Staff shell. No change to Doctor, Admin, login, landing, or portal-selection UI is in scope.
* **Check-in recovery boundary:** the server stores a unique request key and can replay a matching request, but the client keeps the pending payload/key only in the mounted drawer's in-memory attempt object. A reload/unmount loses that recovery payload; a new request key after that can bypass same-key replay. This limitation is already called out in `DEVELOPMENT_STATUS.md`; do not describe current behavior as reload-durable.

## Areas requiring redesign/refactoring

1. **Staff shell/navigation:** `StaffApp.tsx` currently switches among whole-role workspaces rather than the requested task navigation. Reorganize navigation around the six requested destinations while retaining server-authorized role visibility and the Nursing draft-leave guard. A shared shell/Overview must not imply that one role can call another role's writes.
2. **Overview:** add a Staff overview screen that composes only safe, role-authorized server summaries. Do not invent totals from partial lists or show stale cached values as current. It should be useful for a Reception-only, Nursing-only, Checkout-only, and multi-role account.
3. **Check-in and clinical intake handoff:** retain separate Reception check-in and Nursing clinical capture. The check-in drawer currently sends only demographic and encounter details; its UI does not collect patient-reported complaints. Existing `PatientVisit.chiefComplaints` can represent a complaint, but any added field needs explicit provenance and must not be stored as nurse-authored notes. Nursing's current `nursingNotes` field is not a suitable substitute for a patient-reported complaint.
4. **OPD progress:** add a staff-specific queue/progress surface only after defining the safe fields and authorization for each role. Current Staff endpoints expose queue/status fragments at Reception, Nursing, and Checkout boundaries, but not the Doctor queue state. Do not call `/api/doctor-opd/**` from a Staff session.
5. **Follow-up management:** extend the current Reception lifecycle view with an approved staff scheduling workflow (and possibly rescheduling) only after defining who may schedule, which prior encounter anchors the follow-up, and required clinician instruction/audit metadata.
6. **Visual system:** reuse Staff-scoped styles in `StaffPortal.css` and `ReceptionWorkspace.css`; the Reception surface already has stronger focus, status and touch-target conventions than the legacy compact Checkout styles. Align common shell density/spacing/labels without touching global Doctor/Admin styles.

## Confirmed workflow and important gaps

| Stage | Confirmed current behavior | Proposed/absent behavior |
|---|---|---|
| Search/register/check-in | Reception can search an existing patient or register demographics and create a visit, assign an enabled/approved Doctor, set emergency priority and enqueue one Nursing item. The backend runs this as one Reception transaction. | Add a clearly attributed patient-reported complaint to the visit. A general Staff-wide check-in shortcut must still call the Reception-guarded contract. |
| Vitals/allergies/complaints | Nurse claims the queue item, saves a revision with vital ranges and BP consistency validation, allergies/medication reconciliation/nursing notes, then hands off. Current Nursing request does not have a distinct patient-reported complaint field. | Keep an explicit complaint separate from objective measurements and nurse notes; do not make Nurse workflow optional for a Reception-only identity. |
| Doctor handoff/progress | Handoff atomically stores a final `HANDED_OFF` snapshot, marks Nursing queue handed off, sets visit `DOCTOR_WAITING`, creates one Doctor queue entry, and audits it. Doctor transitions are separate and Doctor-authorized. | Provide a Staff-safe, read-only status projection if cross-stage progress is required; decide role filtering and minimum data before implementation. |
| Checkout | Checkout only exposes signed/pending encounters; server verifies consultation signoff, invoice issuance and zero balance to complete checkout. | Integrate its existing component into unified navigation; do not bypass invoice or finance checks. |
| Follow-ups | Reception can list, check in, cancel or mark missed. A checked-in follow-up remains linked to its new visit and clinical status progresses through Doctor start/sign. | Staff scheduling/rescheduling is absent; add only with defined authorization and audit semantics. |

Notably, Reception check-in creates the nursing queue item but does not set `PatientVisit.encounterStatus`; Nursing handoff sets `DOCTOR_WAITING`. Until that point the nursing queue row is the authoritative queue state. Any overview/queue must consume explicit server state and represent a missing encounter status honestly.

## Validation, errors, retries and integrity observations

* Reception check-in has backend validation for exactly one patient source, encounter/follow-up consistency, approved/active assigned Doctor and valid request UUID. The service row-locks an existing patient, writes patient/visit/follow-up/queue within one transaction, checks request replay against actor and normalized payload, and relies on unique request-key/follow-up/queue constraints for concurrent duplicate prevention. The browser's mobile duplicate search is advisory; the reviewed patient mapping/DDL does not make phone unique.
* Check-in client recovery is limited to the open drawer lifetime. Before claiming end-to-end duplicate safety, decide a durable recovery contract (prefer a role/actor-scoped server receipt lookup keyed by the existing request UUID over persisting patient details in browser storage); provide a clear reconciliation path if the server outcome cannot be confirmed.
* New patient check-in's request type embeds the wider `PatientRequest`, but the Staff drawer sends only demographics. Existing-patient check-in also has no complaint property. The visit has a `chief_complaints` field already, so a carefully scoped request/assignment change may not need a column.
* Nursing transactions lock the queue row and enforce claim ownership. Intake values are range-validated and immutable revisions are appended; handoff requires at least one saved intake and an assigned Doctor. There is no request idempotency key for intake saves, so an ambiguous client retry can append a second revision. UI guards reduce accidental duplicates but do not make the API idempotent.
* Billing writes lock invoices/encounters, validate totals/statuses, record audit events, and use UUID idempotency keys plus uniqueness constraints for payment/refund retry. Existing tests cover role rejection, idempotency/concurrency, checkout blockers, audit, and rollback/state transitions.
* Follow-up scheduling and rescheduling currently use Doctor identity/ownership, whereas Reception lifecycle changes use Reception authorization, a row lock, valid reason and an audit record. Never route Staff writes through a Doctor token/scope.
* Security boundaries: active Staff account and active role checks are server-side; Staff auth has trusted-Origin and double-submit CSRF checks for cookie refresh/logout. Keep Reception, Nursing, Checkout, Doctor and Admin APIs/auth separate. Limit patient identifiers, emergency notes, vitals, invoice/payment data and audit content to the roles/tasks that need them.

## Proposed unified Staff navigation

1. **Overview** — concise role-aware server totals and actionable queue summaries.
2. **Patient Check-in** — find existing patient, register if necessary, choose appointment type/Doctor, record reception-appropriate intake, create one encounter.
3. **OPD Queue** — waiting/claimed/handoff and approved operational progress. Reuse nursing queue and handoff; requires a new or extended Staff-safe server projection for post-handoff lifecycle.
4. **Patient Directory** — reuse paginated Reception directory/search and check-in action.
5. **Billing & Checkout** — reuse `BillingWorkspace` and existing CHECKOUT APIs.
6. **Follow-ups** — reuse lifecycle review/check-in/cancel/missed; add create/reschedule only after backend capability and policy approval.

The navigation is a product-level grouping, not a permission grant. Hide/disable destinations not supported by the signed-in account's active roles. On small-clinic accounts with multiple active role assignments, allow navigation between the authorized tasks; on larger clinics keep each role's access limited. Backend authorization remains mandatory even when the frontend hides a destination.

## Files and code anchors

* Frontend routing/session: `src/PortalRouter.tsx`; `src/components/staff/StaffApp.tsx`; `src/auth/staffSession.ts`; `src/components/staff/StaffPortal.css`.
* Reception: `src/components/staff/ReceptionWorkspace.tsx`; `ReceptionCheckInDrawer.tsx`; `ReceptionPatientDirectory.tsx`; `ReceptionFollowUps.tsx`; `ReceptionFollowUpActionDialog.tsx`; `ReceptionRecentCheckIns.tsx`; `ReceptionWorkspace.css`; `src/api/reception.ts`; `src/api/receptionCheckInAttempt.ts`.
* Nursing and Checkout: `src/components/staff/NursingWorkspace.tsx`; `BillingWorkspace.tsx`; `BillingReceiptPrint.css`; `src/api/nursing.ts`; `src/api/billing.ts`; `src/api/billingIdempotency.ts`.
* Backend contracts/services: `src/main/java/com/gbkhealthcare/config/SecurityConfig.java`; `auth/StaffAccessService.java`; `patient/ReceptionController.java`; `patient/ReceptionService.java`; `patient/ReceptionCheckInRequest.java`; `patient/NursingController.java`; `patient/NursingService.java`; `patient/NursingIntakeRequest.java`; `patient/DoctorOpdController.java`; `patient/DoctorOpdService.java`; `patient/PatientFollowUpController.java`; `patient/PatientFollowUpService.java`; `billing/BillingController.java`; `billing/BillingService.java`.

The line references below are relative to the frontend/backend roots at the top of this document and describe the audited working-copy snapshot.

| Evidence | Source reference |
|---|---|
| Portal route separation | Frontend `src/PortalRouter.tsx:6,9-15`. |
| Active Staff roles, profile refresh and rendered workspaces | Frontend `src/components/staff/StaffApp.tsx:10-11,28-37,111-119`; backend `src/main/java/com/gbkhealthcare/auth/StaffAccessService.java:15-39`. |
| Reception Overview/Directory/Follow-ups nav, queue summary, patient search and shared drawer | Frontend `src/components/staff/ReceptionWorkspace.tsx:159-207,243-261`. |
| Check-in UUID, form validation, request payload and demographic/visit form fields | Frontend `src/components/staff/ReceptionCheckInDrawer.tsx:59-60,199-275,312-382`; request types/client `src/api/reception.ts:36-56,85-97`. |
| Nursing draft guard/save/handoff UI | Frontend `src/components/staff/NursingWorkspace.tsx:52-56,80-123`. |
| Billing load/selection/retry and checkout action | Frontend `src/components/staff/BillingWorkspace.tsx:65-172,240-386,1017`. |
| Check-in pending request lifetime and retry payload | Frontend `src/api/receptionCheckInAttempt.ts:12-42`; attempt is in memory; no browser storage is used for check-in recovery. |
| Billing retry record persistence/scope | Frontend `src/api/billingIdempotency.ts:16-23,73-112,234-279`; billing keys/fingerprints use per-tab session storage, separated by staff/operation/record. |
| Staff scope versus Doctor-scope fallback | Backend `src/main/java/com/gbkhealthcare/config/SecurityConfig.java:74-91`; `auth/StaffAccessService.java:18-39`. |
| Reception endpoint roles, service transaction, request replay and concurrent conflict guard | Backend `src/main/java/com/gbkhealthcare/patient/ReceptionController.java:14-99`; `patient/ReceptionService.java:163-242`. |
| Nursing endpoints, claim owner and handoff transition | Backend `src/main/java/com/gbkhealthcare/patient/NursingController.java:14-27`; `patient/NursingService.java:33-115`. |
| Doctor-only queue transition and signoff | Backend `src/main/java/com/gbkhealthcare/patient/DoctorOpdController.java:11-38`; `patient/DoctorOpdService.java:48-147`. |
| Reception versus Doctor follow-up scheduling and lifecycle ownership | Backend `src/main/java/com/gbkhealthcare/patient/ReceptionController.java:61-94`; `patient/PatientFollowUpController.java:24-135`; `patient/PatientFollowUpService.java:47-80,116-180`. |
| Checkout contract, payment/refund idempotency and completion blockers | Backend `src/main/java/com/gbkhealthcare/billing/BillingController.java:3-18`; `billing/BillingService.java:124-328,383-402,463-479`. |
| Complaint/status columns and queue/intake/visit relationships | Backend `src/main/java/com/gbkhealthcare/patient/PatientVisit.java:12-122`; `NursingQueueEntry.java:7-22`; `NursingIntakeRecord.java:8-49`; `DoctorQueueEntry.java:8-23`; `PatientFollowUp.java:8-41`. |
| Local profile source and schema-change caution | Backend `src/main/resources/application-opd-test.properties:1-6`, `application.properties:4-9`; reviewed migration sources under `database/migrations-draft/`. These are not runtime identity evidence. |

The detailed UI scope, backend change list, database impact, and phased acceptance/test matrix are in the companion planning documents.
