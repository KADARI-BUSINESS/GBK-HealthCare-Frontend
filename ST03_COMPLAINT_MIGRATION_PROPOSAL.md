# ST-03 patient-reported complaints migration proposal

**Review only.** The nullable-column design is approved. Execution and application changes remain pending. This proposal is Markdown in the frontend workspace, outside backend migration discovery and startup paths.

## Follow-up verification status

The port 5000 listener is now PID 20184. The supplied `opd-test` startup log is for PID 8720, which is no longer running. Runtime inspection confirmed the current application's identity and loopback MySQL peer, but its resolved catalog and Hibernate mode remain unverified. No SQL connection was opened. Column presence, deployed uniqueness, version, row count, size, and DDL compatibility remain pending. The approved SQL below remains a review draft. The follow-up startup audit found an existing fail-closed datasource initializer. The compatible [owner-operated restart plan](ST03_MIGRATION_BACKUP_ROLLBACK_PLAN.md#owner-operated-controlled-local-restart) relies on its bundled profile checks and a launch-only SQL auto-configuration exclusion. The authorized database password and JWT secret were unavailable to the execution shell, so no restart or schema inspection occurred.

## Proposed change

Once the approved local test target and deployed column absence are verified, review the following as one additive DDL operation against `gbk_healthcare_opd_test`.

```sql
ALTER TABLE patient_visits
ADD COLUMN patient_reported_complaints TEXT NULL;
```

The operation adds a nullable visit-level field without a backfill, new index or foreign key. Existing rows are expected to read null in the new field. Preserve the existing chief complaints, Nursing notes, visit creator and request-key history.

The syntax is supported by the MySQL reference manual. Compatibility with the actual local version, engine, row format, indexes, maximum row size and collation remains unverified. On eligible MySQL 8.x InnoDB tables, adding a column at the end may be metadata-only. Ineligible cases can require a rebuild or copy. Even an online operation can wait for metadata locks. Verify actual prerequisites, concurrent activity and free disk space before approving an algorithm and maintenance window. The plain statement shown above does not constrain the algorithm. [MySQL ALTER TABLE](https://dev.mysql.com/doc/refman/8.0/en/alter-table.html) · [InnoDB online DDL operations](https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-operations.html) · [Online DDL limitations](https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-limitations.html)

## Application compatibility and sequencing

The current explicit JPA mappings should tolerate an extra nullable column. Confirm against actual mapping validation and review native or positional SQL consumers before rollout. Current clients continue to omit the field. The future application should map the nullable `TEXT` column explicitly and continue to start in schema-validation mode. Deploy the vetted schema change first, then deploy the backend that accepts and persists the new optional request property, then enable the drawer field. A frontend that sends the field to an older backend could appear to save a complaint that was never stored, so verify the new contract before enabling the input.

Actual row count and table size are pending the runtime gate. Use [the verification report](ST03_DATABASE_VERIFICATION_REPORT.md) for the required metadata and [the backup and rollback plan](ST03_MIGRATION_BACKUP_ROLLBACK_PLAN.md) for execution gates. Match the repository's reviewed, numbered SQL convention only after deciding the approved release mechanism and confirming the next unused migration identity. This proposal creates no startup-discoverable SQL file.

## Persistence and attribution

- Accept optional `patientReportedComplaints` for existing and newly registered patients. Enforce the same 1,000-character bound in the drawer and Java validation. Define and test the character counting rule consistently in both runtimes.
- Trim the input and normalize omitted, null and blank values to null. Assign the normalized text once when creating the visit in the existing Reception transaction.
- Use the original check-in staff ID and visit creation timestamp as attribution only after validating their write paths and deployed schema. If those fields are insufficient, stop and present the gap for review.
- Compare the normalized incoming text against the stored dedicated field during same-key replay. An identical normalized value may replay; a changed value must conflict. Keep existing ownership, transaction and concurrency handling.
- Leave Doctor consultation edits and Nursing documentation on their existing fields. Do not derive a patient statement from legacy complaints or backfill historical visits. Keep the receipt response free of complaint text.

## Later implementation files

| Area | File and change |
| --- | --- |
| Drawer | `src/components/staff/ReceptionCheckInDrawer.tsx` — labeled optional textarea, counter, focus and errors, normalized payload on both patient paths. |
| Frontend request and replay | `src/api/reception.ts` — optional request property. `src/api/receptionCheckInAttempt.ts` — review the existing cloned payload path and retain UUID-only session storage. `tests/receptionCheckInAttempt.test.mjs` — verify retry retains the original complaint in memory, and storage holds only the key. |
| Request DTO | Backend `src/main/java/com/gbkhealthcare/patient/ReceptionCheckInRequest.java` — optional bounded field, backwards-compatible decoding. |
| Storage | Backend `src/main/java/com/gbkhealthcare/patient/PatientVisit.java` — nullable explicit column mapping. |
| Service | Backend `src/main/java/com/gbkhealthcare/patient/ReceptionService.java` — normalize, assign once, keep attribution and compare against the dedicated field in replay. |
| Regression | Backend `src/test/java/com/gbkhealthcare/patient/ReceptionServiceTest.java` and `ReceptionControllerSecurityTest.java` — both patient types, absent/blank/limit validation, original attribution, complaint mismatch on replay, and role rejection. Add a Doctor draft regression in `DoctorOpdServiceTest.java` proving the dedicated field survives. Verify persistence and transaction rollback on a separately approved isolated datasource. |

No application code or schema was changed.
