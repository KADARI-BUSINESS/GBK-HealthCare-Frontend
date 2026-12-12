# GBK HealthCare Staff Portal — ST-04 Patient Directory

**Status:** Implementation and synthetic verification complete; awaiting owner verification. ST-05 was not started.

## Outcome

Refined the existing Reception Patient Directory within the approved A + C/Royal Violet Staff Portal. The shared Staff header remains the page title. A concise description and server-reported registered total sit above the compact search/sort controls, matching count, patient table and pagination. Search, action, sort field and sort direction share a horizontal desktop toolbar and wrap at narrower widths.

The table gives patient name visual priority and the patient ID secondary emphasis. Age and gender share a compact cell; mobile, registered date and Check in remain available. Row separators, restrained hover feedback, clear table headers and the violet primary Check in action improve scanning and keyboard operation. Responsive rules are scoped to the directory so other Reception tables are unchanged.

The existing directory API, query helper, supported sorting fields, server-side pagination and page sizes 10/20/50 were reused. The UI does not filter the current page or derive totals from loaded records. Registered total is rendered only from the current successful response; loading is explicit and errors show the total as unavailable rather than stale or zero. Empty, error and retry states remain distinct.

Selecting a patient continues through the existing `ReceptionWorkspace` callback into the shared `ReceptionCheckInDrawer`. No second directory, drawer, registration flow, or check-in API was added. Existing patient demographics remain read-only; complaint input, visit type, Doctor selection, eligible follow-up, emergency priority, duplicate-submit protection, receipt recovery and navigation guards were not modified.

## Before and after screenshots

The before captures were already in the repository before ST-04 under `reports/visual-review/after/`; their image dimensions match the requested viewports. The after captures use synthetic patient fixtures and are stored under `reports/staff-phase-4/after/`.

| Viewport | Before | After |
| --- | --- | --- |
| 1920 × 1080 | [Before](reports/visual-review/after/patient-directory-wide.png) | [After](reports/staff-phase-4/after/patient-directory-wide.png) |
| 1440 × 900 | [Before](reports/visual-review/after/patient-directory-desktop.png) | [After](reports/staff-phase-4/after/patient-directory-desktop.png) |
| 1366 × 768 | [Before](reports/visual-review/after/patient-directory-laptop.png) | [After](reports/staff-phase-4/after/patient-directory-laptop.png) |
| 820 × 900 | [Before](reports/visual-review/after/patient-directory-tablet.png) | [After](reports/staff-phase-4/after/patient-directory-tablet.png) |
| 390 × 844 | [Before](reports/visual-review/after/patient-directory-mobile.png) | [After](reports/staff-phase-4/after/patient-directory-mobile.png) |

The automated browser run also records viewport rendering and its assertions in [directory-regression.json](reports/staff-phase-4/after/directory-regression.json).

## Verification

| Check | Result |
| --- | --- |
| Synthetic browser run: `node tests/browser/workspace-regression.cjs directory-after` | Passed |
| Search by name, patient ID and mobile | Passed; each request retained the matching query |
| Server sort ascending and descending | Passed |
| Server pagination and page sizes 10, 20 and 50 | Passed; page and size were verified in requests |
| Registered and matching totals | Passed; mock server totals remained independent of visible page size |
| Empty, delayed-loading, error and retry states | Passed; failure did not display a stale registered total or zero |
| Correct existing patient and shared check-in drawer | Passed; demographics, complaint, Doctor, follow-up and emergency controls verified |
| Browser storage and navigation protection | Passed; synthetic complaint text was absent from local/session storage; task navigation stayed blocked while the drawer was open |
| Reception role gate and keyboard focus | Passed; a Nurse-only fixture resolves to Overview; keyboard focus is visible |
| Responsive rendering | Passed at all five requested viewports with no horizontal overflow or unlabeled icon-only buttons |
| Frontend Node tests: `node --test tests\\*.test.mjs` | 38 passed |
| Frontend lint: `npm run lint` | Passed |
| Frontend production build: `npm run build` | Passed |
| Frontend Git whitespace check: `git diff --check` | Passed before final documentation changes; rerun after final edits |

Receipt recovery and same-key payload behavior remain covered by the existing Reception attempt tests and the prior ST-03 verification record; the directory-specific browser run did not initiate or replay a check-in. No write request was made by the browser run.

## Exact ST-04 files

- `src/components/staff/ReceptionPatientDirectory.tsx`
- `src/components/staff/ReceptionWorkspace.css`
- `tests/browser/workspace-regression.cjs`
- `STAFF_PORTAL_PHASE_4_REPORT.md`
- `STAFF_PORTAL_IMPLEMENTATION_PLAN.md`
- `DEVELOPMENT_STATUS.md`
- `reports/staff-phase-4/after/patient-directory-wide.png`
- `reports/staff-phase-4/after/patient-directory-desktop.png`
- `reports/staff-phase-4/after/patient-directory-laptop.png`
- `reports/staff-phase-4/after/patient-directory-tablet.png`
- `reports/staff-phase-4/after/patient-directory-mobile.png`
- `reports/staff-phase-4/after/directory-regression.json`

`src/api/receptionDirectoryQuery.ts`, the existing API implementation, and backend source/configuration were not changed. Both worktrees contained substantial pre-existing changes; those changes were preserved.

## Backend, database and limitations

- **Backend impact:** None. No backend source, configuration, service, controller, role policy or API contract changed. Reception remains the UI role required for the Directory; backend authorization is unchanged.
- **Database impact:** None. No connection, query, migration, write or patient-record access occurred.
- **Live integration:** Not performed. ST-03 live MySQL/schema verification remains pending and is not represented as complete by this phase.
- **Validation boundary:** All directory browser responses used synthetic fixtures. Screen-reader testing and live authenticated checks were not performed. The prior screenshots are existing pre-phase artifacts rather than new captures of the exact dirty worktree immediately before this edit.

ST-04 is complete and awaits owner verification. Stop here; do not begin ST-05.
