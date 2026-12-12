# Autonomous task backlog

Status applies to the current pass. COMPLETE indicates completion within the stated offline scope.

| Phase | Status | Evidence and next step |
| --- | --- | --- |
| 1 Product audit | COMPLETE | Used the existing audit and both Git baselines. Prioritized misleading billing outcomes and the visit detail response race. |
| 2 Design system | COMPLETE | Retained the Royal Violet tokens and the prior shared improvements. See QUALITY_REVIEW.md for the current evidence. |
| 3 Doctor experience | COMPLETE | Hardened selection in Today's Visits and verified out-of-order responses. Live signing remains blocked. |
| 4 Reception | BLOCKED | Existing drawer, Directory and queue flows remain. Durable receipts require a data model and endpoint decision. See FINAL_COMPLETION_REPORT.md. |
| 5 Nursing | COMPLETE | Retained prior intake and handoff guards and reviewed the synthetic workspace. Live transition verification remains blocked. |
| 6 Billing and Checkout | COMPLETE | Verified duplicate protection, refresh recovery and separate mutation outcomes with mocked responses. Live payments and refunds remain blocked. |
| 7 Patient Records | COMPLETE | Retained prior cancellation of superseded reads and reviewed the workspace. Confirm access and export against an approved test dataset. |
| 8 Admin | COMPLETE | Verified catalogue mutation and read failure handling with synthetic fixtures. Native prompt replacement remains a separate improvement. |
| 9 Authentication and shell | COMPLETE | Reviewed three sign-in surfaces with synthetic sessions. Live cookies, CSRF and refresh remain blocked pending runtime identity. |
| 10 Backend reliability | BLOCKED | Offline tests review role and state transitions. Durable recovery and persisted concurrency require separate verification and approval. |
| 11 Frontend engineering | COMPLETE | Lint, frontend tests and build passed. Current application uses fetch wrappers and hooks. There is no RTK Query layer to tune. |
| 12 Responsive and accessibility | COMPLETE | Rendered five viewports and verified Reception drawer focus. Broader keyboard journeys, screen-reader and contrast review remain pending. |
| 13 Regression prevention | COMPLETE | Passed Node, safe Maven tests and focused browser flows. Database-backed tests remain pending. |
| 14 Local integration | BLOCKED | Port 5000 is listening. Confirm effective profile and schema before using authenticated local routes. Writes require explicit approval. |
| 15 Production readiness | COMPLETE | Documented operational checks and release blockers. No deployment work. |

## Priorities

1. Confirm the actual backend profile and database using trusted runtime evidence from the same process.
2. With explicit approval, run the OPD transaction plan in TEST_REPORT.md on disposable synthetic fixtures.
3. Approve an immutable Reception receipt design before requiring recovery across reloads.
4. Complete accessible task journeys and replace native Admin Billing prompts with validated forms as a focused follow-up.
5. Preserve and investigate the eight-visit batch separately after owner authorization.

## Independent visual feedback

| Priority | Current scope and remaining evidence |
| --- | --- |
| 1 Typography | Added shared type and control sizing. The browser audit records computed values and scale. |
| 2 Shell | Aligned expanded sidebars, active indicators and top bars. Collapsed Doctor/Admin and narrow Staff navigation retain existing role checks. |
| 3 Doctor dashboard | Replaced the enabled-account metric with an authorized queue preview. Signed counts describe active queue records still visible to the doctor. Daily completion totals remain unsupported by that endpoint. |
| 4 Consultations | Reviewed a populated synthetic encounter. Improved workspace prompts and context typography while retaining draft and signing guards. |
| 5 Nursing | Compact queue, explicit clinic-time timestamp and day/hour duration. Historical active records require a verified runtime to investigate. |
| 6 Reception | Consolidated directory controls and retained the drawer, queue counts and server-side pagination. Durable recovery stays blocked on an approved contract and persistence design. |
| 7 Checkout | Elevated invoice state, amount and readiness. Missing invoice amounts render as unavailable. Live reconciliation remains blocked. |
| 8 Records | Default 10 records, clearer dates and a populated synthetic history. Live ownership and export verification remain pending. |
| 9 Admin | Added a Staff access shortcut and removed API implementation copy. |
| 10 Authentication | Retained split-screen branding and autocomplete tokens. Verified authenticated mock login aliases replace themselves with dashboard routes. Password-manager behavior and cookies still require real browser profiles and verified backend context. |
