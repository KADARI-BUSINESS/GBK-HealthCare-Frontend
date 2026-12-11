# ST-03 migration backup and rollback plan

**Preparation only.** Backup, restore, DDL and application deployment were not executed.

## Owner-operated controlled local restart

The owner approved a controlled restart after the startup checks. No restart occurred because the execution shell lacks the authorized database password and JWT secret. PID 20184 remains running on port 5000. Use the verified IntelliJ configuration and its existing authorized credentials. Confirm there are no active clinical or financial operations before gracefully stopping only that verified GBK process.

1. Use the backend checkout with `SPRING_PROFILES_ACTIVE=opd-test` as the only profile and with the existing approved credential environment. Review parent environment inheritance, JVM options and external config for conflicting settings. Set `OPD_TEST_ADMIN_BOOTSTRAP_ENABLED=false` in that launch environment.
2. Use the bundled profile datasource URL `jdbc:mysql://127.0.0.1:3306/gbk_healthcare_opd_test`. The application initializer verifies this URL, the expected username and driver, and `ddl-auto=validate` before Spring initializes the datasource. Leave the initializer in force. Avoid all external datasource properties and all `spring.sql.init.*`, Flyway and Liquibase properties because the guard rejects those keys even when they disable initialization.
3. Use one-time IntelliJ program arguments for the remainder:

   ```text
   --spring.profiles.active=opd-test
   --server.address=127.0.0.1
   --server.port=5000
   --spring.jpa.hibernate.ddl-auto=validate
   --spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.sql.init.SqlInitializationAutoConfiguration
   --app.security.bootstrap-doctor.enabled=false
   --spring.mail.test-connection=false
   ```

4. Confirm startup, the new PID, listener, startup profile, and the loaded backend's fail-closed initializer. Verify the resolved datasource catalog and Hibernate mode through the guarded launch and existing authorized diagnostics if available. Record only redacted evidence. Do not turn on a new diagnostic endpoint. If any critical value remains uncertain, stop before table inspection.
5. Only after passing that gate, use the existing authorized local read-only account if available to verify the connection identity and run the metadata and aggregate queries. Leave the verified backend running. Backup and migration execution remain outside this verification.

## Proposed backup

Scope the future logical backup to the single verified local catalog `gbk_healthcare_opd_test`, including its table definitions and data, views, triggers, routines and events. Exclude other catalogs and server-level users or grants. A whole-catalog backup necessarily contains the records stored in that catalog. Confirm that scope before execution and handle the data as an opaque protected artifact. Do not query, identify, or extract the incomplete eight-visit batch.

Use an existing authorized backup account and an access-restricted local directory outside Git and synced folders. Verify the dump-client version and required privileges against the verified server. For a verified transactional catalog, the proposed command is:

```powershell
mysqldump --protocol=TCP --host=127.0.0.1 --port=3306 `
  --user=APPROVED_BACKUP_ACCOUNT --password `
  --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF `
  --routines --events --triggers --databases gbk_healthcare_opd_test `
  --result-file="C:\secure-local-backups\gbk_healthcare_opd_test_pre_st03.sql"
```

The client prompts for credentials and writes directly to the protected file. Replace the example account and output path with approved values. `--single-transaction` protects the transactional snapshot, so confirm engines and avoid concurrent DDL during the dump. If nontransactional tables or client/privilege incompatibilities are found, review a different consistency procedure before the maintenance window.

Verify successful exit, a nonempty output, restricted permissions, and a SHA-256 hash recorded apart from the dump. Check expected object coverage without printing record contents. With separate authorization, rehearse a restore on a disposable isolated instance, review object counts and aggregate row counts, and confirm client/version compatibility. Never direct a backup rehearsal at the running application datasource.

## Execution sequence after separate approval

1. Prove the live Spring target and then the SQL connection identity. Complete the [metadata checks](ST03_DATABASE_VERIFICATION_REPORT.md), including actual column absence and the request-key uniqueness constraint. Stop on a mismatch.
2. Assess table size, engine, row format, free disk and expected DDL algorithm. Review the maintenance window and acceptable lock wait. Coordinate a quiet period for backup and DDL, with application writes paused through an approved operational procedure if required.
3. Capture and verify the scoped backup. Retain the baseline table metadata and exact row count. Confirm the authorized DDL operator and retain execution evidence without credentials or patient data.
4. Execute the [reviewed change](ST03_COMPLAINT_MIGRATION_PROPOSAL.md) only against the verified `gbk_healthcare_opd_test` target. If the column is already present, compare its definition and stop for review.
5. While writes remain paused, verify that the new column is nullable `TEXT`, existing columns, keys and relationships remain intact, the total row count matches baseline and the new field is null for existing rows. Review DDL outcome and abort deployment if postconditions fail.
6. Deploy and validate the new backend mapping and request contract against the authorized local target, then enable the frontend. Use synthetic disposable records only with separate approval for live writes.

### Post-migration verification queries for the later approved window

```sql
SELECT DATABASE() AS database_name, @@hostname AS database_host,
       @@port AS database_port, VERSION() AS database_version;

SHOW CREATE TABLE patient_visits;
SHOW INDEX FROM patient_visits;

SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_SET_NAME, COLLATION_NAME
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'patient_visits'
  AND COLUMN_NAME = 'patient_reported_complaints';

SELECT COUNT(*) AS visit_rows,
       COUNT(patient_reported_complaints) AS populated_complaint_rows
FROM patient_visits;
```

The expected populated count immediately after the additive change is zero while writes are paused. Record aggregate values only.

## Application rollback and retention

If release validation fails, disable the new frontend input and roll back the backend artifact as needed. Retain the nullable column and any recorded complaints, and verify that the prior application and existing check-ins still work against the additive schema. A successful MySQL ALTER should not be treated as a statement that can be undone with a later transaction rollback.

Any decision to remove the column or restore a backup requires separate destructive-action approval, investigation of intervening writes, and a reviewed privacy and clinical retention plan. Record the custodian, retention period, access controls and eventual disposal policy for backups. Preserve newly recorded complaints and their attribution before any destructive action.
