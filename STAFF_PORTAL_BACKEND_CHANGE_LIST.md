# GBK HealthCare Staff Portal — Backend Change List

**Phase:** 0 planning only; backend was not edited.  
**Evidence basis:** current backend working tree, including pre-existing uncommitted changes.

## Authorization boundary

`SecurityConfig` assigns Staff scope to `/api/staff/**`, `/api/reception/**`, `/api/nursing/**`, and `/api/billing/**`. Reception controllers require `StaffRole.RECEPTION`; Nursing requires `NURSE`; Billing services require `CHECKOUT`. `StaffAccessService` verifies enabled account and active role assignment. Other `/api/**` surfaces, including `/api/doctor-opd/**` and existing follow-up scheduling, require Doctor scope. Preserve the separate Staff, Doctor and Admin auth/session boundaries. A Staff shell or combined workflow does not change server authority.

## Existing Staff endpoints and contracts

| Method and path | Request / response | Required role | Existing behavior |
|---|---|---|---|
| `POST /api/auth/staff/login` | `StaffLoginRequest` → access response with roles and CSRF token; refresh/CSRF cookies | Public entry, trusted Origin enforced | Creates independent Staff session. |
| `POST /api/auth/staff/refresh`, `GET /api/auth/staff/csrf`, `POST /api/auth/staff/logout` | Cookies, CSRF header and Origin → rotated token/CSRF response or no content | Public entry with Origin + double-submit checks | Rotates/revokes Staff refresh session; do not consolidate with Doctor/Admin. |
| `GET /api/staff/me` | No body → profile with active Staff identity/roles | Active Staff | UI obtains authoritative role assignments. |
| `GET /api/reception/patients?query=` | Search string → `ReceptionPatientSummary[]`, maximum 25 | RECEPTION | Searches ID/name/mobile, used for patient lookup and duplicate-mobile warning. |
| `GET /api/reception/patients/directory` | `query,page,size,sort,direction` → directory page with records and server totals | RECEPTION | Allows sizes 10/20/50 and allow-listed sort fields. |
| `GET /api/reception/doctors` | None → approved/enabled Doctor options | RECEPTION | Source for check-in assignment. |
| `GET /api/reception/patients/{patientId}/scheduled-follow-ups` | Patient ID → unlinked scheduled follow-up options | RECEPTION | Check-in options; verifies patient exists. |
| `GET /api/reception/queue-summary` | None → waiting-for-nursing and emergency-waiting counts | RECEPTION | Counts today's queue in Asia/Kolkata. |
| `GET /api/reception/follow-ups?status=` | Optional lifecycle status → lifecycle response list | RECEPTION | Supports SCHEDULED, CHECKED_IN view, IN_PROGRESS, COMPLETED, CANCELLED, MISSED. |
| `GET /api/reception/follow-ups/{id}/audit` | Follow-up ID → audit rows | RECEPTION | Reads lifecycle audit. |
| `PUT /api/reception/follow-ups/{id}/cancel` or `/missed` | `{reason}` → updated lifecycle response | RECEPTION | Valid reason required; checked-in records cannot be changed; missed requires a date before clinic today. |
| `POST /api/reception/check-ins` | `ReceptionCheckInRequest` → `ReceptionCheckInResponse` (201) | RECEPTION | New/existing patient, encounter type, assigned Doctor, request UUID, optional source follow-up and emergency details. DTO enforces exactly one of patient ID/new patient and valid follow-up combination. |
| `GET /api/nursing/queue` | None → active Nursing queue entries | NURSE | Includes patient/visit identity, assigned Doctor, emergency flag, claim state and elapsed seconds. |
| `POST /api/nursing/queue/{id}/claim` or `/release` | Queue ID → queue item | NURSE | Claim/release transitions are row-locked; release restricted to claiming nurse and before handoff/Doctor work. |
| `GET /api/nursing/queue/{id}/intakes` | Queue ID → ordered intake revisions | NURSE who owns active claim | Claim-owner check. |
| `POST /api/nursing/queue/{id}/intakes` | `NursingIntakeRequest` → one immutable DRAFT revision (201) | NURSE who owns active claim | Optional measurement fields have range and BP consistency validation; text fields length-limited. |
| `GET /api/nursing/queue/{id}/audit` | Queue ID → audit metadata | NURSE who owns active claim | Claim-owner check. |
| `POST /api/nursing/queue/{id}/handoff` | Queue ID → Doctor queue ID, visit, assigned Doctor and WAITING status | NURSE who owns active claim | Requires a saved intake and assigned Doctor; records handoff snapshot, queue/status transition and audit. |
| `GET /api/billing/services`, `/outstanding`, `/checkout-queue` | None → services, outstanding invoices, or signed/pending checkout projection | CHECKOUT | Server data supplies the service catalog, queue, balance and blockers. |
| `GET /api/billing/encounters/{visitId}/invoices` | Visit ID → invoice list | CHECKOUT | Encounter-scoped history. |
| `POST /api/billing/encounters/{visitId}/invoices` | Line service/quantity and discount → invoice response | CHECKOUT | Requires signed encounter; rejects an existing active invoice; prices/tax snapshotted from configured active services. |
| `POST /api/billing/invoices/{id}/issue` or `/void` | Invoice ID → invoice response | CHECKOUT | Invoice state machine guards issue/void operations. |
| `POST /api/billing/invoices/{id}/payments` | Payment fields + UUID `Idempotency-Key` → invoice response | CHECKOUT | Validates invoice state, amount/balance, payment method and sensitive reference text; same key/same details replays; same key/different details conflicts. |
| `POST /api/billing/invoices/{id}/payments/{paymentId}/refunds` | Amount/reason/reference + UUID key → refund response | CHECKOUT | Validates payment belongs to invoice and refund cannot exceed unrefunded amount; key reuse protected. |
| `POST /api/billing/invoices/{id}/adjustments` | Amount/reason → invoice response | CHECKOUT | Cannot adjust draft/void invoices or drive total below zero/already-paid value. |
| `POST /api/billing/invoices/{id}/complete-checkout` | Invoice ID → invoice response | CHECKOUT | Requires signed consultation, issued invoice, zero balance and pending checkout. Writes completion actor/time and audit. |
| `GET /api/billing/invoices/{id}/audit` | Invoice ID → billing audit list | CHECKOUT | Reads billing audit. |

Patient registration/list/visit APIs under the general `/api/**` surface and Doctor follow-up scheduling APIs are not Staff alternatives; `SecurityConfig` routes them to Doctor scope.

## Encounter and follow-up transitions

* Reception check-in creates a `PatientVisit` and `NursingQueueEntry(status=WAITING)`. In the reviewed `ReceptionService.checkIn`, `encounterStatus` is not assigned yet; the nursing queue row is authoritative before handoff.
* Nurse claim: `WAITING → CLAIMED`; claiming staff and timestamp are stored. Release returns `CLAIMED → WAITING` for the same nurse only, before handoff/Doctor consultation.
* Nurse save appends DRAFT intake revisions. Handoff appends a `HANDED_OFF` snapshot, transitions Nursing entry to `HANDED_OFF`, sets visit `DOCTOR_WAITING`, creates one Doctor queue row in `WAITING`, and records audit in one service transaction.
* Doctor-only transitions are in `DoctorOpdService`: Doctor queue `WAITING → CLAIMED → IN_CONSULTATION`; `IN_CONSULTATION → ON_HOLD → IN_CONSULTATION`; sign sets queue/encounter `CONSULTATION_SIGNED`, consultation `SIGNED`, checkout `PENDING`.
* Checkout invoice flow: `DRAFT → ISSUED → PARTIALLY_PAID/PAID` as applicable; draft void remains guarded. Checkout completes only with signed consultation, issued invoice, and zero outstanding balance. A refund or adjustment that creates a balance can reopen checkout to `PENDING`.
* Follow-up starts as `SCHEDULED`. Reception check-in links a new visit and records `checkedInAt`/audit but leaves lifecycle status `SCHEDULED`; Doctor consultation start changes it to `IN_PROGRESS`, signing completes it. Reception may cancel or mark missed only while not checked in; missed is allowed only for a past clinic date. Doctor owns schedule/reschedule/complete/cancel endpoints today.

## Transaction, duplication, idempotency and validation

* **Reception check-in:** one `@Transactional` service method. Existing patient is selected `FOR UPDATE`; follow-up row is locked/read for check-in and checked against patient, status and existing linked visit. Replays with the same request UUID return the prior visit/queue only when actor and normalized request match. Unique request UUID, unique follow-up source, and unique Nursing row are final concurrent guards. Patient creation and linked follow-up update roll back with downstream visit/queue failure. The browser duplicate-mobile lookup is advisory, not a hard unique constraint.
  * Server-side same-key replay is durable through `patient_visits.check_in_request_key`, but the frontend's pending payload/key is only in memory for the mounted drawer. There is no Staff endpoint to retrieve a prior result by key. Reload/session loss can therefore make a caller submit a new key after an uncertain success; define a safe actor-scoped recovery/receipt lookup (or another approved approach) before promising full retry durability.
* **Nursing:** each mutation is transactional and locks the queue row. Claim ownership is enforced on intake history/save/audit/handoff/release. Revisions and audit are appended in the same transaction. Intake save itself has no idempotency key; ambiguous retries can append identical values as a new revision. Handoff is protected by queue state/ownership and unique queue relationships.
* **Billing:** service-level role guard on every staff operation; transaction + pessimistic invoice/visit locking. Payment/refund idempotency key is UUID, with unique key constraints and request equivalence checks. Financial values are calculated/reconciled server-side. Audit events accompany mutations.
* **Clinical validation:** check-in DTO verifies source and encounter/follow-up consistency and active approved Doctor. Nursing DTO applies vital ranges, optional nulls, blood-pressure systolic > diastolic and 10k text caps. Handoff requires a saved intake and assigned Doctor, but does not require each vital or allergy field. No additional clinical requirements should be invented without clinical-owner approval.
* **Follow-up validation:** Reception cancel/missed requires 1–1000 character reason; only unlinked scheduled records can change; missed requires prior calendar day in clinic time zone. Staff schedule/reschedule has no current endpoint.

## Backend changes proposed for later phase

| Priority | Proposal | Source changes likely | Database |
|---|---|---|---|
| Required for reported complaint | Add a validated, bounded `patientReportedComplaints` field to check-in request/client. Store it in existing `PatientVisit.chiefComplaints` for new and existing patient encounters, preserving the label as patient-reported in UI. Do not overload nursing notes. | `patient/ReceptionCheckInRequest.java`, `ReceptionService.java`; possibly request DTO/client validation; `frontend/src/api/reception.ts` | No new column if visit's existing `chief_complaints` semantics are approved. If clinical owner requires separate provenance/field, re-evaluate schema. |
| Required for unified OPD progress | Define a Staff-safe read-only queue projection that returns only fields needed for work status and is filtered by active Reception/Nurse/Checkout roles. Never expose Doctor clinical work/notes via Doctor endpoint or broaden a Staff role's patient access accidentally. | New DTO/service/controller or narrowly extended existing role endpoints; `SecurityConfig` only if a precise Staff-scoped mapping is required. | No table needed; check query/index needs after contract and workload review. |
| Required if Staff schedules follow-ups | Add Reception-guarded create and, if approved, reschedule endpoints; require valid source visit, date, limits and actor audit; honor checked-in/terminal lifecycle rules. Require explicit scheduling authority/clinician instruction semantics. | `patient/ReceptionController.java`, `ReceptionService.java`, follow-up DTO/service; `PatientFollowUp` only if existing lifecycle cannot express requirement. | Existing `patient_follow_ups` and audit model appear sufficient; verify actual schema before later implementation. |
| Required before claiming reload-durable check-in retries | Define an actor-scoped way to resolve an uncertain check-in by the existing request UUID and return only the safe original receipt; preserve request ownership checks and avoid storing patient details in local storage by default. | `patient/ReceptionController.java`, `ReceptionService.java`, a safe response/lookup DTO; frontend `src/api/receptionCheckInAttempt.ts` and drawer recovery state. | Existing `check_in_request_key` may suffice; confirm actual unique constraint/schema before relying on it. |
| Optional resilience | Decide whether intake save needs server idempotency for network ambiguity. Do not silently deduplicate identical clinical snapshots; define retry semantics before implementation. | Nursing request/service/repository and frontend client only if accepted. | Potential unique idempotency storage; avoid unless proven necessary and approved. |

Do not combine Reception check-in, Nursing capture, and Doctor handoff in one controller call. Current services may be reused sequentially by their authorized callers; bypassing the claim owner, nurse audit actor, immutable signed snapshot, or role checks is unsafe. A single trained staff member can execute multiple stages only when the account holds the corresponding active roles and completes those stages under the proper identity/guard.

## Relevant tests and follow-up verification

Existing focused tests include `ReceptionControllerSecurityTest`, `ReceptionServiceTest`, `NursingServiceTest`, `PatientFollowUpLifecycleStateTest`, `BillingCheckoutLifecycleTest`, `BillingIdempotencyConcurrencyTest`, and billing security/service tests. The backend tree's test files are currently dirty/untracked in places; Phase 1 should preserve them and add tests without overwriting existing changes.

Required additions: Reception complaint saved for both existing/new patient; no patient/visit/queue partial persistence on failure; new queue endpoint denies each unassigned role and Doctor/Admin scope; only safe fields returned; role combinations expose the right menu/data; follow-up create/reschedule rejects invalid visit/date/terminal/checked-in state and audits actor; payment/refund retries and clinical workflow regression remain unchanged. Run targeted mocked/H2 tests first. Any authenticated MySQL verification requires proof of effective `opd-test` + selected schema and separate owner authorization for disposable writes.
