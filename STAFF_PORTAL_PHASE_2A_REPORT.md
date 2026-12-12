# GBK HealthCare Staff Portal — Phase 2A

**Status:** ST-02A implemented for owner visual review. ST-02B awaits approval.

## Implemented changes

One Royal Violet Staff shell replaces the departmental switcher and Reception sub-navigation. It adds a 240 px expanded sidebar, a 72 px icon rail, mobile navigation, a shared page title and account controls. Task links use `/staff/dashboard?task=…` and support browser Back and Forward. Existing Staff login and dashboard URLs continue to work.

Reception retains its existing Overview, server counts, session-only recent check-ins, and quick patient search. Patient Check-in reuses that search and the same drawer used by the directory and follow-ups. OPD Queue identifies its current scope as Nursing intake and handoff. Nursing-only and Checkout-only users get links to their existing workflows on Overview. An active account with no eligible roles gets an access message.

## Navigation capability matrix

| Destination | RECEPTION | NURSE | CHECKOUT | Active account without these roles |
| --- | --- | --- | --- | --- |
| Overview | Existing Reception overview | Nursing link | Checkout link | Role-assignment guidance |
| Patient Check-in | Yes | — | — | — |
| OPD Queue | — | Existing Nursing workflow | — | — |
| Patient Directory | Yes | — | — | — |
| Billing & Checkout | — | — | Yes | — |
| Follow-ups | Existing Reception lifecycle | — | — | — |

A combined-role account receives the union of its task links. Active roles come from `/api/staff/me`. The URL cannot grant a role. If a selected task becomes unauthorized, the shell returns to Overview and removes that task's UI.

## Before and after at 100% zoom

| Viewport | Before | After |
| --- | --- | --- |
| 1920 × 1080 | [Before](reports/staff-phase-2a/before-combined-1920x1080.png) | [After](reports/staff-phase-2a/after-combined-1920x1080.png) |
| 1440 × 900 | [Before](reports/staff-phase-2a/before-combined-1440x900.png) | [After](reports/staff-phase-2a/after-combined-1440x900.png) |
| 1366 × 768 | [Before](reports/staff-phase-2a/before-combined-1366x768.png) | [After](reports/staff-phase-2a/after-combined-1366x768.png) |
| 820 × 900 | [Before](reports/staff-phase-2a/before-combined-820x900.png) | [After navigation open](reports/staff-phase-2a/after-combined-820x900.png) |
| 390 × 844 | [Before](reports/staff-phase-2a/before-combined-390x844.png) | [After navigation open](reports/staff-phase-2a/after-combined-390x844.png) |

Additional synthetic captures show the [collapsed sidebar](reports/staff-phase-2a/after-collapsed-1440x900.png), [Reception only](reports/staff-phase-2a/after-reception-1440x900.png), [Nursing only](reports/staff-phase-2a/after-nurse-1440x900.png), [Checkout only](reports/staff-phase-2a/after-checkout-1440x900.png), [no eligible roles](reports/staff-phase-2a/after-no-roles-1440x900.png), [Nursing intake](reports/staff-phase-2a/after-nursing-intake-1440x900.png), [Checkout queue](reports/staff-phase-2a/after-billing-queue-1440x900.png), and [mobile Patient Check-in](reports/staff-phase-2a/after-check-in-390x844.png).

## Verification

| Check | Result |
| --- | --- |
| Frontend lint, production build, existing Node tests | Passed. All 32 Node tests passed. Production build used the localhost API override. |
| Git diff checks | Passed in both repositories. |
| Existing Chrome workspace regression | 130 captured views with zero issues flagged by the harness. The Staff locators were updated to use the task menu. |
| Role and session matrix | Combined, Reception-only, Nursing-only, Checkout-only and no-role fixtures passed. Direct unauthorized destinations fell back to Overview. Verified active-role refresh, revocation, mocked server rejection, sign-out, restoration and expiration. |
| Nursing state | An open claimed intake with an unsaved draft was retained when departure was declined through both the menu and browser Back. |
| Billing state | An unsaved invoice line remained when departure was declined. In-flight operations also block the shell leave guard. |
| Reception state | Browser Back kept an unresolved check-in open. Retry sent the same request key and payload and resolved to one confirmed visit in the fixture. Verified drawer entry from New patient, quick search, Patient Directory and Follow-ups, including focus return. |
| Navigation and accessibility | Checked keyboard opening and dismissal, visible focus, focus return, task heading focus, collapse and expansion, and history navigation. No horizontal overflow or page console errors in the focused Staff checks. |

## Exact files changed

- Created `src/components/staff/StaffShell.tsx` and `src/components/staff/staffTasks.ts`.
- Updated `src/components/staff/StaffApp.tsx` and `src/components/staff/StaffPortal.css`.
- Updated `src/components/staff/ReceptionWorkspace.tsx`, `src/components/staff/ReceptionWorkspace.css`, `src/components/staff/ReceptionPatientDirectory.tsx`, and `src/components/staff/ReceptionFollowUps.tsx`.
- Updated `src/components/staff/BillingWorkspace.tsx` and `tests/browser/workspace-regression.cjs`.
- Created this report and 18 PNG captures under `reports/staff-phase-2a/`. Updated `STAFF_PORTAL_IMPLEMENTATION_PLAN.md` and `DEVELOPMENT_STATUS.md`.

## Limitations, impact and approval

Check-in recovery remains in memory for the active Staff session. Reload, tab closure, session loss, or role revocation can end that recovery context. Role revocation takes precedence over retaining protected patient or billing state. The existing browser leave warning protects pending check-in attempts from accidental reload or exit where the browser permits it.

Backend impact and database impact are both zero. No backend source, configuration, API contracts, authorization rules, database records, or schema changed. Verification used synthetic responses and did not access MySQL, the eight-visit batch, or production infrastructure. The Doctor and Admin portals, landing page, and login pages were outside this change.

The owner’s remaining decision is visual approval of ST-02A. The recommended next phase is ST-02B, a role-aware operational Overview using approved server summaries. Cross-role OPD status and Staff follow-up scheduling require separate capability and authorization decisions.
