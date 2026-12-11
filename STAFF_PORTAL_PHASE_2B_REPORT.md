# GBK HealthCare Staff Portal — Phase 2B

**Status:** ST-02B implemented on `feature/portal-ui` for owner verification. A + C is the single locked Staff Portal design reference.

## Approved layout

The existing Royal Violet shell, sidebar sizes, header, account controls, mobile navigation, and guarded routing remain in place. Overview follows the approved order: Clinic overview with the Asia/Kolkata date, freshness and actions, four headline metrics, the four-stage patient flow, and the two authorized lower summary panels. The Board keeps Intake, Waiting, Consultation, and Checkout in that reading order at every width. Tablet and phone layouts wrap the lanes into two rows. The Table provides the same deduplicated visits and links to authorized workflows.

The Check-in shortcut opens the existing Patient Check-in task with quick patient search, the shared drawer, session-only recent check-ins, and the Reception nursing counts. Manage appointments opens Follow-ups. Open billing opens Billing & Checkout. These links go through the shared guarded navigation.

## Data sources and scope

| Surface | Existing authorized source | Meaning and fallback |
| --- | --- | --- |
| Today's visits | No matching Staff response | An em dash. The existing queues are incomplete slices of today's clinic visits. |
| Waiting | No Staff Doctor-queue response | An em dash. Reception's waiting-for-nursing count stays on Patient Check-in. |
| With doctor | No matching Staff response | An em dash. Checkout confirms a signed consultation only for visits awaiting checkout. |
| Completed | No matching Staff response | An em dash. The pending checkout response excludes completed checkout. |
| Intake | `GET /api/nursing/queue`, NURSE | Active WAITING and CLAIMED nursing visits, without a date cutoff. Uses server elapsed seconds and emergency priority when supplied. |
| Waiting and Consultation lanes | No matching Staff response | The lanes explicitly require future OPD integration. |
| Checkout lane and pending checkout count | `GET /api/billing/checkout-queue`, CHECKOUT | Complete response for signed consultations with PENDING checkout, across dates. Counts distinct visit IDs. A confirmed checkout row takes precedence if independently fetched intake and checkout snapshots overlap. |
| Follow-ups today | `GET /api/reception/follow-ups`, RECEPTION | Distinct appointments scheduled for the current Asia/Kolkata calendar date, excluding cancelled and missed appointments. The unfiltered endpoint returns the full lifecycle list. |

The screen fetches only the sources associated with verified active roles. It keeps each source independent, so a failed read leaves successful sources visible. Malformed or failed responses stay unavailable. Only a successful empty result can produce zero. Refresh supersedes in-flight reads, and rows and counts are withheld after a failed refresh or once a snapshot is two minutes old. The freshness labels reflect the most recent successful authorized reads. Role changes reset the Overview data and session expiry removes the screen.

## Role behavior

| Active roles | Available data and actions |
| --- | --- |
| RECEPTION, NURSE, CHECKOUT | All supported Overview data and actions. |
| RECEPTION only | Check-in and today's follow-ups. Intake and Checkout show access requirements without retrieving queue rosters. |
| NURSE only | Active Nursing intake and a link to OPD Queue. |
| CHECKOUT only | Pending checkout visits, count, and links to Billing & Checkout. |
| None of these roles | Clinic access guidance, unavailable lane labels, and no Overview API reads. |

## Screenshots at 100% zoom

Before captures come from the accepted ST-02A shell. The 820 px and 390 px before captures show its navigation drawer open.

| Viewport | Before · ST-02A | After · Board | After · Table |
| --- | --- | --- | --- |
| 1920 × 1080 | [Before](reports/staff-phase-2a/after-combined-1920x1080.png) | [Board](reports/staff-phase-2b/board-1920x1080.png) | [Table](reports/staff-phase-2b/table-1920x1080.png) |
| 1440 × 900 | [Before](reports/staff-phase-2a/after-combined-1440x900.png) | [Board](reports/staff-phase-2b/board-1440x900.png) | [Table](reports/staff-phase-2b/table-1440x900.png) |
| 1366 × 768 | [Before](reports/staff-phase-2a/after-combined-1366x768.png) | [Board](reports/staff-phase-2b/board-1366x768.png) | [Table](reports/staff-phase-2b/table-1366x768.png) |
| 820 × 900 | [Before](reports/staff-phase-2a/after-combined-820x900.png) | [Board](reports/staff-phase-2b/board-820x900.png) | [Table](reports/staff-phase-2b/table-820x900.png) |
| 390 × 844 | [Before](reports/staff-phase-2a/after-combined-390x844.png) | [Board](reports/staff-phase-2b/board-390x844.png), [full page](reports/staff-phase-2b/board-390x844-full.png) | [Table](reports/staff-phase-2b/table-390x844.png) |

Additional captures cover [empty Board](reports/staff-phase-2b/empty-board-1440x900.png), [empty Table](reports/staff-phase-2b/empty-table-1440x900.png), [partial failure](reports/staff-phase-2b/partial-board-1440x900.png), [Reception](reports/staff-phase-2b/role-reception-1440x900.png), [Nursing](reports/staff-phase-2b/role-nurse-1440x900.png), [Checkout](reports/staff-phase-2b/role-checkout-1440x900.png), and [no eligible roles](reports/staff-phase-2b/role-no-roles-1440x900.png).

## Verification

- Frontend lint, 35 Node tests, the production build with a localhost API override, and both Git diff checks passed.
- The existing workspace Chrome regression reported 140 rendered views and zero flagged issues. Focused Chrome checks covered both views at five sizes, equal visit sets, role-specific requests, empty and malformed responses, partial failure, loading, expiry of stale data, refresh, role revocation and session expiry. No page-level horizontal overflow or console errors were found. On phones the Table scrolls inside its own region.
- Shortcut, keyboard, Back and Forward, and sidebar size checks passed. Mocked Reception retry reused the exact request key and payload. Recent check-ins and the shared drawer remain part of the existing Reception workspace, and the Nursing and Billing draft guards passed targeted regressions.

## Changed files

- Added `src/components/staff/StaffOverview.tsx`, `src/components/staff/StaffOverview.css`, and `src/components/staff/staffOverviewData.ts`.
- Updated `src/components/staff/StaffShell.tsx`, `src/components/staff/staffTasks.ts`, `src/components/staff/ReceptionWorkspace.tsx`, and `src/components/staff/ReceptionWorkspace.css`.
- Updated `src/api/nursing.ts`, `src/api/billing.ts`, and `src/api/reception.ts` to accept abort signals for the reused reads.
- Updated `tests/browser/workspace-regression.cjs` and added `tests/staffOverviewData.test.mjs`.
- Added this report and 18 PNG captures under `reports/staff-phase-2b/`. Updated `STAFF_PORTAL_IMPLEMENTATION_PLAN.md` and `DEVELOPMENT_STATUS.md`.

## Limitations and impact

Overview uses independent snapshots and manual refresh. It cannot provide the full journey of a visit until an approved Staff-safe OPD projection and matching clinic metrics are available. Card actions open the relevant existing workspace. Check-in recovery remains in memory for the active session.

Backend and database impact are zero. No backend source, API contract, authorization rule, database record, or schema changed. All checks used synthetic data. ST-03 remains pending a separate owner instruction.
