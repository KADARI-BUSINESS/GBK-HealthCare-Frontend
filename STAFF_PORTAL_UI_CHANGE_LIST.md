# GBK HealthCare Staff Portal — UI Change List

**Phase:** 0 planning only; no application UI changes made.  
**Design inputs:** [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)

## Confirmed UI available for reuse

| Existing file/component | Reusable behavior |
|---|---|
| `src/components/staff/StaffApp.tsx` | Staff session restoration, profile/role verification, active-role workspace switching, Nursing leave guard, sign-out protections. |
| `src/components/staff/ReceptionWorkspace.tsx` | Reception Overview, server queue summary, patient search, shared drawer entry, session-only recent check-ins, current view routing. |
| `src/components/staff/ReceptionCheckInDrawer.tsx` | Existing/new patient check-in, validation, duplicate-mobile prompt, Doctor/follow-up selection, emergency priority and retry-on-uncertain request. |
| `src/components/staff/ReceptionPatientDirectory.tsx` | Server paging/sorting/search, registered total, per-row check-in action. |
| `src/components/staff/ReceptionFollowUps.tsx` and `ReceptionFollowUpActionDialog.tsx` | Lifecycle filters, actions, reason collection, refresh, follow-up check-in. |
| `src/components/staff/NursingWorkspace.tsx` | Claim/release, edit/save revisions, measurement entry, allergies, reconciliation, notes, guard and handoff confirmation. |
| `src/components/staff/BillingWorkspace.tsx` | Server-backed checkout queue, invoices, payment/refund/adjustment, checkout completion and error handling. |
| `src/components/staff/StaffPortal.css` and `ReceptionWorkspace.css` | Staff-scoped shell and responsive styles, focus treatment, panel/queue patterns. Align Checkout's compact styling as part of the task. |

`StaffPortal.css` currently uses a blue-led palette and compact control heights (e.g. 34–43px in common shell/workspace rules); Reception has more consistent 44px navigation/control targets and explicit focus outlines in `ReceptionWorkspace.css`. Reconcile Staff screens with the Royal Violet tokens in the design system and normalize frequent actions/inputs to its control guidance, without changing Doctor/Admin/global login styling.

## Proposed six-screen navigation

| Navigation item | Current implementation | Planned UI change | Access/data rule |
|---|---|---|---|
| **Overview** | Reception has an Overview inside `ReceptionWorkspace`; Nursing and Checkout land directly in their single workspaces. | Add a shared, role-aware overview panel with actionable links and server-provided totals/status. Do not calculate totals from a page slice or stale cache. | Render only counts available to active assigned roles; every target action is still rechecked by its API. |
| **Patient Check-in** | Reception search/new patient registration/check-in are embedded in `ReceptionWorkspace` and `ReceptionCheckInDrawer`. | Make this a first-class destination and preserve one shared drawer for search, directory and follow-up entry points. Add a patient-reported complaint input with explicit source/meaning; ensure it also works for an existing patient. | Reception role required. Combined guided flow may hand off to Nursing only if the account has NURSE access; never execute Nursing writes under Reception authority. |
| **OPD Queue** | `NursingWorkspace` contains the waiting/claimed Nursing queue. Reception has only server counts; Checkout only sees signed encounters awaiting checkout. | Add an OPD progress view to present the queue stage and next action, using a defined server-safe projection. Preserve nurse-specific claim/intake actions in Nursing workspace or a shared component. | Do not call Doctor queue APIs from Staff. Post-handoff progress is not currently exposed to Staff and needs an approved Staff API/role visibility policy. |
| **Patient Directory** | `ReceptionPatientDirectory` is a Reception subview. Overview search overlaps but is a faster check-in path. | Promote to first-class navigation; keep paged directory and the quick search affordance in Check-in. Share query/selection logic only where it reduces divergence. | Reception role required; retain response totals and paging. |
| **Billing & Checkout** | Full `BillingWorkspace` is the CHECKOUT workspace. | Move behind first-class navigation; normalize typography, layout, button/touch sizes and empty/error/confirmation patterns with other Staff screens, retaining receipt print stylesheet. Avoid parallel/duplicate billing screens. | CHECKOUT role required. Keep balances, statuses, calculations and readiness from server responses. |
| **Follow-ups** | `ReceptionFollowUps` supports status/search, check-in, cancel and missed. It does not create/reschedule. | Promote to first-class navigation. Add a scheduling/rescheduling dialog only after a Staff-authorized backend contract and source-visit policy are agreed. Keep action reasons, lifecycle and linked visit visible. | Current list/actions require Reception. New schedule/reschedule permission must be explicit, auditable and not inherited from Doctor APIs. |

## Redesign and refactoring guidance

1. **Keep one Staff shell.** Refactor `StaffApp.tsx` to represent the six destinations and per-item role capability, not six duplicate portal shells. Maintain session revalidation and the Nursing unsaved-draft navigation guard. A multi-role account can move between assigned tasks; single-role accounts see only permitted entries.
2. **Separate route/navigation from feature engines.** Reception, Nursing and Billing already own distinct state and API boundaries. Keep their workflows as components and mount the relevant view in a shared navigation outlet. Don't flatten clinical/financial state into one global form.
3. **Reuse, don't duplicate patient search.** Keep quick search for immediate check-in and directory for paginated lookups. The existing drawer remains the single check-in form. Avoid making `PatientRegistration.tsx` a second Staff registration path.
4. **Keep reported and measured data distinct.** Label patient-reported complaint separately from measured vitals and nursing assessment. Follow the shared design convention to keep encounter identity, assigned Doctor, queue status and save state visible.
5. **Use explicit states throughout.** Every async panel should distinguish loading, ready, unavailable/error, empty, mutation in progress, confirmed completion and stale/unverified data. Failed post-mutation refresh must not erase the success confirmation or display stale data as fresh.
6. **Do not invent all-role dashboard totals.** Pull server totals from existing role-guarded APIs. Add a constrained server projection only if aggregation is necessary and approved.
7. **Make retry durability honest.** Check-in retry keeps the original payload/key only while the drawer remains mounted. Include an explicit design/acceptance decision for reload/session-loss recovery before claiming duplicate-safe completion; avoid browser persistence of patient details unless privacy/security review approves it. Billing retry keys already use staff-scoped session storage.
8. **Scope styling to Staff.** Prioritize `StaffPortal.css`, `ReceptionWorkspace.css`, and existing billing receipt styles; do not change global Doctor/Admin or shared login/landing styling as part of this Staff redesign.

## Proposed new frontend components (not yet implemented)

* `StaffOverview.tsx` — role-filtered summary/action links using server data.
* `StaffTaskNavigation.tsx` or a small navigation model within `StaffApp.tsx` — six destinations with active-role capability mapping and accessible current-page state.
* `OpdQueueWorkspace.tsx` — staff-safe progress projection; dependent on backend authorization/contract decision.
* `ReceptionFollowUpScheduleDialog.tsx` — schedule/reschedule interface using an existing visit as the parent and clear clinician instruction context; dependent on the new Reception API policy.

These are candidates, not a requirement to add four files: reuse current components and prefer a smaller implementation.

## Validation and tests to add/extend in Phase 1+

* Extend existing tests: `tests/receptionCheckInAttempt.test.mjs`, `tests/receptionDirectoryQuery.test.mjs`, `tests/receptionFollowUpRules.test.mjs`, `tests/receptionQueueAndRecent.test.mjs`, `tests/billingIdempotency.test.mjs`.
* Extend `tests/browser/workspace-regression.cjs` for single-role/multi-role navigation, role-hidden destinations, new overview and patient check-in flows, queue unavailable/loading states, and no unsaved Nursing draft loss.
* Add focused component tests only if a suitable existing runner is already present; `package.json` currently exposes build and lint but no test script. Do not add tooling just to execute Phase 0.
* Keep fixtures synthetic. Assert that failed/partial server reads do not become zero totals, stale queue state is not labeled current, retrying ambiguous check-in reuses the same payload/key, and financial totals/status come from server data.
