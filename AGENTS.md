# GBK HealthCare frontend

- Preserve existing work in this repository and the separate Spring Boot repository. Review both working trees before changing shared behavior.
- Use `PROJECT_CONTEXT.md` for workspace boundaries and `DESIGN_SYSTEM.md` for interface conventions. Record implementation and verification progress in `DEVELOPMENT_STATUS.md`.
- Keep existing role and patient-access boundaries in place. Use server responses for operational totals and statuses.
- Verify the local test profile and schema before live authenticated checks. Use mock fixtures for write workflows unless the owner approves disposable live fixtures. Production, cloud services, migrations, and the incomplete eight-visit batch are outside scope.
- Run targeted checks for changed modules and the production build before reporting completion. Keep patient information and credentials out of logs, screenshots, and test output.
