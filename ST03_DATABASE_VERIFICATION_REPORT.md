# ST-03 database verification report

**Disposition:** Startup audit completed. Owner-operated restart is pending. Database inspection did not proceed. Migration execution awaits separate approval.

## Owner-reported schema change and implementation requirement

The owner reports manually adding `patient_visits.patient_reported_complaints` as nullable `TEXT` with collation `utf8mb4_bin`, with 25 total visits, zero populated complaint values, and zero migration warnings. This is owner-supplied evidence. The original migration target, backup status and effective backend runtime configuration have not been independently established.

No migration was repeated. The implementation maps the column explicitly and requires it in every database where the backend build is deployed. The dedicated column and check-in actor are insert-only in JPA, alongside the original creation timestamp. The isolated H2 mapping test does not verify the deployed MySQL schema, triggers or server session. Before any authenticated local integration, verify the running Spring profile, actual datasource catalog, and effective Hibernate schema mode. Before deployment, verify the column on that exact target. Live write tests require separate approval.

## Runtime evidence ? follow-up

The owner supplied an IntelliJ startup log showing active profile `opd-test` for PID 8720 on port 5000. That evidence applies to PID 8720. The prior verification documented a different backend process, PID 25192.

| Check | Evidence for the current listener | Result |
| --- | --- | --- |
| Backend identity and port | PID 20184 started on 6 December 2026 at 20:26:23 IST and owns the IPv4 listener on port 5000. JVM diagnostics show the GBK Spring Boot main class, IntelliJ launcher, backend checkout on the classpath and expected backend working directory. PID 8720 no longer exists. | Current backend verified. Startup log is for a different process. |
| Local MySQL peer | PID 20184 has established TCP connections to `127.0.0.1:3306`. PID 9460, `mysqld`, owns the listener. | Socket peer verified. Catalog unverified. |
| Spring profile | Owner evidence confirms `opd-test` on PID 8720, and the saved IntelliJ environment specifies it. PID 20184 has no allow-listed profile launch flag or Java system property. | Effective profile on PID 20184 unverified. |
| Effective datasource | Owner-supplied profile file points to `127.0.0.1:3306/gbk_healthcare_opd_test`. PID 20184 has no allow-listed datasource or Hikari URL/catalog override in its command line or JVM system properties. The TCP peer provides no catalog identity. | Effective JDBC catalog unverified. |
| Hibernate mode | Owner-supplied profile file specifies `validate`. PID 20184 has no allow-listed Hibernate or JPA schema-action override in its command line or JVM properties. No resolved Hibernate setting was available. | Effective mode unverified. |
| Inherited and external configuration | Selected Spring and Java override names were absent from the inspecting shell and accessible Windows user and machine environment scopes. These checks do not reconstruct the IntelliJ parent's environment snapshot or the Java child's inherited values. No external `application*.properties`, YAML or YML was found in the backend working directory, its standard `config` directory or immediate subdirectories. No allow-listed external config selector appeared among JVM properties or launch flags, and no config import was found in the checked-in resource scan. | Effective inherited values and externally selected sources remain unverified. |
| Runtime diagnostics | Read-only `jcmd` diagnostics succeeded. The JVM management agent reports disabled, and the backend's dependency and resource scan found no configured Actuator route for these properties. | No available diagnostic established the resolved values. |

Only allow-listed matches and presence indicators were recorded. No credential values or environment dumps were emitted.

### Remaining gate

Provide redacted runtime evidence tied to the current listener that establishes the active profile, resolved datasource or pool endpoint and selected catalog, and resolved Hibernate schema mode. The old PID's startup message, saved IntelliJ settings, and a loopback socket cannot supply that evidence. Without it, the authorized read-only schema inspection remains deferred. If matching evidence is unavailable, the [backup and rollback plan](ST03_MIGRATION_BACKUP_ROLLBACK_PLAN.md) proposes a separately approved controlled restart-then-verification procedure.

## Controlled restart audit

The current IPv4 listener on port 5000 remains PID 20184, previously verified as the IntelliJ-launched GBK backend. No process was stopped, so there is no new PID or new startup evidence. MySQL and the frontend were left alone. The absence of an active clinical or financial operation was not established. Confirm a quiet window before restarting.

| Startup surface | Finding and required control |
| --- | --- |
| Application entry point and initializer | `HealthcareBackendApplication` registers `LocalDatasourceSafetyInitializer`. With only `opd-test` active, it requires the exact bundled test JDBC URL, expected driver and username, `ddl-auto=validate`, and the expected profile and credential environment variables. It rejects datasource overrides from command-line arguments, environment variables, system properties and external property files. |
| Resource configuration | Reviewed base, production, OPD test and schema-test resource profiles. The base profile contains `ddl-auto=update`. The OPD test profile sets `validate`, and the initializer rejects alternate Hibernate and Jakarta schema generation actions. Choose only the OPD test profile. |
| SQL initialization | The safety initializer rejects all `spring.sql.init.*` keys, including `spring.sql.init.mode=never`, and any Flyway or Liquibase configuration. No Flyway or Liquibase dependency or conventional startup SQL script was found. Spring Boot 3.5.6 contains `SqlInitializationAutoConfiguration`; excluding that class for this launch is the proposed equivalent control. Leave the safety initializer active. |
| Account creation | Production and local Admin runners use their respective profiles. OPD-test Admin bootstrap reads `OPD_TEST_ADMIN_BOOTSTRAP_ENABLED` from the process environment; omit it or set it to false. The Doctor bootstrap reads `app.security.bootstrap-doctor.enabled`; set it explicitly to false. Both runners can write an account when enabled. |
| Other lifecycle hooks | The source scan found no scheduled methods, PostConstruct methods, ApplicationReadyEvent handlers or other identified startup database writers beyond the bootstrap runners. |
| External integrations | Email support is present. The mail send occurs in the report-delivery flow, with no identified startup sender. Set `spring.mail.test-connection=false` for the one-time launch. No application AWS SDK or cloud startup client was identified in the code/dependency scan. |
| IntelliJ and credentials | The saved configuration has the owner-listed four environment names, including `SPRING_PROFILES_ACTIVE=opd-test`. No relevant VM/program option was found in that saved entry. The authorized database password and JWT secret are unavailable in the execution shell and accessible User/Machine scopes. The owner can launch through IntelliJ using the existing authorized secrets. |

Do not use the exact CLI datasource and `spring.sql.init.mode=never` arguments in this build: the startup guard would reject them before datasource initialization. The [owner-operated launch checklist](ST03_MIGRATION_BACKUP_ROLLBACK_PLAN.md#owner-operated-controlled-local-restart) uses the bundled, initializer-validated datasource and a process-only SQL auto-configuration exclusion. The proposed launch was reviewed statically. It has not been executed.

No new startup occurred. Effective profile, catalog and Hibernate mode for the current listener remain unverified. MySQL version, actual table metadata, row counts, sizes and deployed uniqueness cannot be reported until the runtime gate passes.

## Static table findings

These findings are from `PatientVisit.java`, `ReceptionService.java`, `reception_opd_migration.sql`, and review draft `database/migrations-draft/V002__patient_core.sql`. They describe intended structures. The deployed table was not inspected.

| Item | Static evidence | Deployed state |
| --- | --- | --- |
| `chief_complaints` | Visit property exists and is Doctor-editable. The draft visit DDL specifies nullable `VARCHAR(1000)`. | Unverified |
| `checked_in_by_staff_id` | Nullable JPA field populated from the authenticated Reception actor. Draft foreign key references `staff_accounts(id)`. | Unverified |
| `created_at` | Draft `DATETIME(6) NOT NULL`. Reception assigns the creation time in Asia/Kolkata. | Unverified |
| `check_in_request_key` | Nullable 36-character key. JPA and draft SQL declare single-column unique key `uk_patient_visits_check_in_key`. | Unverified |
| `patient_reported_complaints` | Explicit nullable TEXT mapping, insert-only in JPA. | Owner reported present. Target-specific verification pending. |
| Relationships | Draft relationships cover patient, assigned Doctor, check-in Staff, source follow-up and Nursing entry to visit. | Unverified |
| Engine and encoding | The draft specifies InnoDB, `utf8mb4`, and `utf8mb4_0900_ai_ci`. | Unverified |
| Table rows and size | Owner reports 25 rows and zero populated statements. | Target-specific count and size unverified. |

Reception sets the original actor from the authenticated staff identity and the creation time at check-in. Both fields are insert-only in JPA, and the implementation review found no application update targeting those fields. The deployed trigger and constraint state remains unverified. No additional attribution columns were added.

## Deferred read-only checks

After confirming the running backend target, open a separate TCP connection restricted to the verified loopback instance and expected test catalog, preferably with a read-only account. Stop if the connection identity differs. The following statements are prepared for that later verification.

```sql
SELECT DATABASE() AS database_name, @@hostname AS database_host,
       @@port AS database_port, VERSION() AS database_version;
SHOW CREATE TABLE patient_visits;
SHOW FULL COLUMNS FROM patient_visits;
SHOW INDEX FROM patient_visits;

SELECT ENGINE, ROW_FORMAT, TABLE_COLLATION, TABLE_ROWS,
       DATA_LENGTH, INDEX_LENGTH, DATA_LENGTH + INDEX_LENGTH AS estimated_bytes
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'patient_visits';

SELECT TABLE_NAME, COLUMN_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME,
       REFERENCED_COLUMN_NAME
FROM information_schema.KEY_COLUMN_USAGE
WHERE REFERENCED_TABLE_SCHEMA = DATABASE()
  AND ((TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'patient_visits')
       OR REFERENCED_TABLE_NAME = 'patient_visits')
ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION;

SELECT COUNT(*) AS visit_rows FROM patient_visits;
```

Verify that the unique index covers the full request-key column on its own and record only the structure and aggregate results. `TABLE_ROWS` is an estimate for InnoDB. The separate count is exact for the read's snapshot. No patient-level or eight-visit batch query was prepared or run.

No MySQL connection, metadata or aggregate query, backup, migration, database write, or backend restart was performed.
