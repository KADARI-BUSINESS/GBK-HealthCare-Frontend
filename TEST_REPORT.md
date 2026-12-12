# Regression and OPD verification plan

Local writes remain blocked pending confirmation of the effective test runtime and explicit approval for disposable synthetic fixtures. Record HTTP results and database invariants with IDs redacted from shared reports.

| Workflow | Expected interface and API results | Expected data invariant |
| --- | --- | --- |
| Reception registration and check-in | Submit a new synthetic patient, then check in an existing fixture. Review shared-phone candidates and preserve an unchanged request key after an ambiguous outcome. | One confirmed visit and one waiting Nursing entry per accepted attempt. Identical retries replay the same visit. |
| Emergency and Nursing | Confirm priority and optional note, then claim as authorized Nursing staff. Save vitals, attempt handoff with dirty inputs, then save and hand off. | Handoff creates one immutable Nursing snapshot and one Doctor queue entry. A stale or unauthorized transition leaves both unchanged. |
| Doctor | Open assigned encounter, switch sections with an unsaved draft, save, sign, and test access as another Doctor. | Final record and authorized queue transition occur once. Drafts and concurrent writes follow existing lifecycle rules. |
| Billing and Checkout | Select encounter, verify totals and unavailable states, issue invoice, record synthetic payment, check retries, then verify refund and checkout eligibility. | Ledger, invoice balance and checkout state agree. Replay creates no additional ledger entry. |
| Follow-up | Verify scheduling, linking, cancellation and missed-date eligibility around midnight IST. | One linked visit for eligible check-in. Failed or forbidden actions leave the follow-up unchanged. |
| Sessions and role boundaries | Check no-session, wrong-role, expiry, refresh, CSRF, sign-out and role changes with local test accounts. | Protected reads and writes respect existing access restrictions. |
| Operational recovery | Exercise duplicate, timeout and failed-refresh cases. Confirm domains record the intended outcome when the UI cannot refresh. | Request keys and committed data remain consistent, with no samples from the incomplete eight-visit batch. |

Offline execution excludes database-backed suites. Use the existing cached Mockito agent if the JVM cannot self-attach. Run the browser matrix only with synthetic responses and an explicit localhost API override.

## Autonomous verification results

- Frontend lint, production build and 29 Node tests passed.
- Backend compile, test compile and 273 offline tests passed after synchronizing the CSV export test. Six database-backed tests were excluded. The earlier run reproduced the test-only race inside MockMvc response header handling.
- The synthetic Chrome regression covers Admin Billing mutation and refresh outcomes, duplicate prevention, retained inputs on rejection, late visit details, and Reception drawer focus entry, containment and restoration.
- The browser run uses a localhost API override and intercepts API calls with synthetic fixtures. To reproduce on Windows with Chrome installed, set `$env:VITE_API_BASE_URL = 'http://localhost:5000'`, run `npm.cmd run build`, then run `node tests/browser/workspace-regression.cjs final` from the frontend root.
- Local port 5000 returned HTTP 200 for the credential-free Reception CORS preflight. The response allowed `http://localhost:5173` with credentials. Effective profile and schema were not established and no authenticated requests were attempted.

## Independent visual review regression

- Built with the explicit loopback API override and rendered 27 synthetic views at the five required viewport sizes. All 135 measures report device scale 1 and page scale 1. The matrix detected no document-level overflow, unlabeled buttons or unexpected visible alerts. The loading and error cases intentionally exercise Doctor queue messaging.
- Verified populated clinical consultation, selected Nursing intake, patient history, and Reception drawer keyboard focus. Re-ran visit response ordering and Admin Billing recovery checks. Mocked authenticated sessions left the login route in all three portals, and Admin browser history restored the section on back and forward navigation.
- Run `node tests/browser/workspace-regression.cjs visual` after a loopback-override build to reproduce the [visual review evidence](reports/visual-review/after/).
- Added Nursing wait formatter tests for multi-day waits, invalid values and equivalent local/UTC clinic timestamps.
