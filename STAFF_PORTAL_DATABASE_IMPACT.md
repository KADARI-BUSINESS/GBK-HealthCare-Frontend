# GBK HealthCare Staff Portal — Database Impact

**Phase:** 0 static schema audit only. No database connection, data read, write, schema inspection command, migration, or repair was performed.  
**Expected test target (not runtime-verified):** `gbk_healthcare_opd_test`.

## Verification boundary

The repository contains JPA entity mappings and standalone/review SQL plus a `database/migrations-draft` sequence. These describe intended structures, not proof of what is installed in MySQL. The `opd-test` source configuration names the local test schema, but effective Spring profile/process datasource was not verified. The default application configuration allows Hibernate `ddl-auto=update`; the OPD test profile is configured for validation. Runtime overrides may alter either. No connection is authorized until the active profile and selected catalog of the same process have been safely verified, and write workflows additionally require approved disposable fixtures.

The documented incomplete eight-visit batch was not inspected or altered.

## Mapped tables and relationships relevant to Staff Portal

| Table / entity | Relationship and use |
|---|---|
| `staff_accounts` / `StaffAccount` | Staff identity; enabled status and contact/authentication fields. |
| `staff_role_assignments` / `StaffRoleAssignment` | Many role rows per staff account; active/revoked assignment metadata and assigning Admin ID. Unique `(staff_id, role_code)` and active role index. Current role codes are Reception, Nurse and Checkout. |
| `patients` / `Patient` | Patient demographics and legacy Doctor ownership (`doctor_account_id`); legacy clinical fields also exist. Patient phone is not declared unique in the reviewed mapping/draft. |
| `patient_visits` / `PatientVisit` | Many visits per patient; visit-level complaints, vitals, encounter assignment, Reception actor, emergency data, optional source follow-up, request key, encounter/consultation/checkout state and audit actor/time fields. Optional assigned Doctor is distinct from legacy patient ownership. |
| `nursing_queue_entries` / `NursingQueueEntry` | One row per visit, queue state, creator time, claimant and handoff time. |
| `nursing_intake_records` / `NursingIntakeRecord` | Multiple immutable revisions per Nursing queue entry; measurements, allergies, medication reconciliation, Nursing notes, draft/handed-off state and signed timestamp. |
| `nursing_intake_audit_events` / `NursingIntakeAuditEvent` | Queue/intake action metadata and Staff actor/revision/time. |
| `doctor_queue_entries` / `DoctorQueueEntry` | One Doctor queue row per Nursing queue row and per visit, assigned Doctor, state and queue/consultation timestamps. Doctor workflow remains outside Staff authorization. |
| `doctor_opd_audit_events` / `DoctorOpdAuditEvent` | Doctor queue/consultation actions. |
| `patient_follow_ups` / `PatientFollowUp` | Each follow-up references an originating visit; an optional linked visit represents check-in via the linked visit's unique `source_follow_up_id`. Includes scheduled date, status, timestamps, actor/reason metadata for cancel/missed. |
| `patient_follow_up_audit_events` / `PatientFollowUpAuditEvent` | Lifecycle state/action, actor type/id, reason, optional encounter and time. Current code writes STAFF or DOCTOR actor type. |
| Billing tables | `billable_services` → versioned `billable_service_prices`; `billing_invoices` references visit, patient and Staff/Admin actors; `billing_invoice_lines` references invoice/service/price snapshot; `billing_payments` references invoice/Staff; `billing_refunds` references payment/Staff; `billing_adjustments` references invoice/Staff; `billing_audit_events` references invoice and actor metadata. |

## Constraints and indexes observed in mappings / draft SQL

* `patient_visits`: unique check-in request key and unique source follow-up (nullable for legacy/non-follow-up visits); patient and assigned Doctor/staff foreign keys; indexes on `(assigned_doctor_id, visit_date)` and `(checkout_status, checkout_completed_at)`.
* `nursing_queue_entries`: unique patient visit; status/created time and claimant/status indexes; visit and claimant foreign keys.
* `nursing_intake_records`: unique `(queue_entry_id, revision)`; queue/recorded time index; queue and nurse foreign keys.
* `doctor_queue_entries`: unique Nursing entry and visit; assigned Doctor/status/created index; FKs to Nursing entry, visit and Doctor.
* `patient_follow_ups`: status/date and visit indexes; required originating visit FK; follow-up can have more than one schedule per original visit according to the reviewed mapping.
* Billing mappings/scripts include unique invoice number, unique `(service_id, version)`, unique `(invoice_id, idempotency_key)` for payment, unique `(payment_id, idempotency_key)` for refund, invoice/service/actor FKs, and indexes for queue/history.
* `staff_role_assignments`: unique `(staff_id, role_code)` and `(role_code, active, staff_id)` index.
* Staff, Nursing, follow-up, Doctor OPD, and Billing audit tables retain actor/time/action data. Review each payload before showing it outside its source role.

The companion scripts in `database/migrations-draft/V001..V010` are explicitly draft. Root scripts such as `reception_opd_migration.sql`, `nursing_intake_migration.sql`, `billing_migration.sql`, `checkout_follow_up_lifecycle_migration.sql`, and `billing_payment_refund_idempotency_migration.sql` are source artifacts, not evidence that a particular database has those columns/constraints.

## Impact assessment for proposed portal

| Proposed capability | Existing persistence fit | Schema impact assessment |
|---|---|---|
| Unified overview and role-aware links | Existing server queue summary, Nursing queue and Checkout queue are persisted data sources. | None expected. Prefer role-filtered server endpoints; do not add a materialized totals table. |
| Check-in and existing/new patient | Existing patient, visit, assigned Doctor, Staff checker, emergency priority, request key, follow-up source, and Nursing queue entities are mapped. | None expected for current transaction. Duplicate phone is advisory, not guaranteed by a unique constraint. Do not add phone uniqueness without collision/data-owner review. |
| Patient-reported complaint | `patient_visits.chief_complaints` already exists. It is currently populated from initial patient request for new patients and is updatable by Doctor consultation workflow; Reception check-in DTO/client do not presently provide this field. | Likely no column if the existing field is approved for the patient's reported content and the source is labeled in the UI. Separate attribution requirements could justify a new audit/data field; not established, so do not add one in Phase 0. |
| Nursing vitals/allergies | Existing immutable `nursing_intake_records` holds vitals, allergies, medication reconciliation and Nursing notes. | None expected. Keep separate from patient-reported complaint. |
| OPD queue progress | Existing visit status, Nursing queue, Doctor queue, timestamps and audits hold lifecycle. | No new table is apparent. A Staff-safe query/DTO is missing; inspect whether current indexes support the approved role-scoped projection before considering an index. |
| Staff follow-up scheduling | Existing follow-up parent visit, date/notes/status and actor audit fields can represent a follow-up; Reception currently only checks in/cancels/marks missed. | No new table expected if existing `visit_id` and audit event semantics fit Staff-originated schedules. Do not implement until valid source-visit, clinician direction, role and edit policy are approved. |
| Billing & checkout | Existing invoice/payment/refund/adjustment/audit relationships and idempotency constraints support current workflows. | None expected. Keep all totals and decisions server-owned. |

## Recommendation

**Current recommendation: zero schema changes for the proposed initial UI/navigation work.** The likely functional additions (complaint input on an existing visit, role-limited status projection and Staff follow-up scheduling) appear representable with existing tables and fields, subject to the semantic/authorization decisions above. Schema changes remain conditional if source attribution, query performance or audit requirements cannot be satisfied by the current model.

Before any later schema decision:

1. Obtain redacted evidence that the actual running Spring process uses `opd-test` and the selected local `gbk_healthcare_opd_test` catalog.
2. Only then perform read-only schema inspection, confirming tables, columns, indexes, constraints and storage engines against the current mappings and migration scripts.
3. Do not apply DDL, migrations, data repair, seed data, or edits to the incomplete eight-visit batch under this plan. Any future migration requires a distinct explicit approval and backup/rollback plan.
