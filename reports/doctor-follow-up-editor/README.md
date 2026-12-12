# Doctor Follow-up Management edit redesign

## Root causes

- The Doctor table used fixed-width columns and an overflow-hidden wrapper. Inline editing put a full date trigger, notes input, and Save/Cancel pair inside those narrow cells. The date trigger had competing long text, fixed-size adornments and a redundant action label, while the two action buttons could wrap separately.
- The calendar was absolutely positioned with a width capped at its enclosing cell. Its seven grid tracks shrank while individual controls still needed readable minimum space. Increasing the calendar z-index could not overcome the table's clipping boundary. Patient History also loaded a duplicate set of picker styles that could restore the same absolute positioning.
- The standalone DatePicker update uses browser top-layer placement and viewport clamping. It stays in the modal's accessibility and focus scope. A React body portal is available for ordinary forms without native popover support, and the fallback inside a modal opens inline in its scrollable content. Date keys remain local-calendar strings throughout and the visible date format is compact.

## Behavior and scope

Only scheduled follow-ups without a linked check-in have an Edit action. The updated modal displays the patient name and ID, previous visit, read-only status, date and multiline notes. It uses the same PUT route and values as the previous editor. Cancel discards the local draft. Errors use the shared dialog's inline alert and keep both fields. The confirmation shows the updated date only after an HTTP success and triggers a list refresh. Full notes open in an accessible shared dialog.

The checked-in registration success modal uses a checkmark and no separate nurse image. The follow-up success state reuses the shared premium dialog and the approved female healthcare illustration from the existing Nursing handoff workflow. No registration content or workflow was changed.

The shared picker is used by Patient History and the standalone Patient Registration component. The current Doctor navigation does not expose the standalone registration screen. Patient History was exercised through its normal route. The shared picker preserves caller-supplied date limits. Doctor rescheduling retains the existing required-date rule without adding a new minimum.

## Screenshots

All images show synthetic fixtures.

| View | Before | After |
| --- | --- | --- |
| Desktop editor and calendar | [Clipped inline calendar](before/desktop-inline-calendar.png) | [Edit modal](after/desktop-edit.png) · [Calendar](after/desktop-calendar.png) |
| Mobile editor and calendar | [Clipped inline calendar](before/mobile-inline-calendar.png) | [Edit modal](after/mobile-edit.png) · [Calendar](after/mobile-calendar.png) |
| Desktop results | [Table](before/desktop-table.png) | [Updated table](after/desktop-updated-table.png) · [API error](after/desktop-error.png) · [Success](after/desktop-success.png) |
| Mobile results | [Table](before/mobile-table.png) | [Updated table](after/mobile-updated-table.png) · [API error](after/mobile-error.png) · [Success](after/mobile-success.png) |
| Shared Patient History picker | | [Mobile scheduling calendar](after/mobile-shared-calendar.png) |

## Modified files

- `src/components/FollowUpManagement.tsx` and `FollowUpManagement.css` move editing out of the table and add the responsive date and notes presentation.
- `src/components/EditFollowUpModal.tsx` adds the reusable edit and success states.
- `src/components/common/DatePicker.tsx`, `DatePicker.css` and `clinicCalendarDate.ts` handle the shared calendar and date-only presentation.
- `src/components/common/ConfirmDialog.tsx` adds optional styling and disabled-confirm inputs for the edit modal.
- `src/components/PatientRecordsCalendar.css` keeps only the Patient History form styles and removes its duplicate picker stylesheet rules.
- `tests/browser/follow-up-editor.cjs` covers the synthetic Doctor workflow. This report, captures, and `DEVELOPMENT_STATUS.md` document the work.

## Checks

TypeScript, ESLint, all 47 Node tests, and the production build passed. The build used a localhost API override and retains the existing model-viewer chunk-size advisory. Browser checks used 1440 × 900 and 390 × 844 viewports with the browser session set to America/Los_Angeles to exercise date-only behavior outside the clinic time zone. [Browser verification](after/verification.json)

No live records, backend APIs or database schema were changed. No anatomy source, cloud service or deployment was used for this work.
