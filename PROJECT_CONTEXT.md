# Project context

The frontend is a React and TypeScript application built with Vite. The sibling Spring Boot project serves the APIs and uses MySQL. The development target is the `opd-test` profile and `gbk_healthcare_opd_test` schema. Treat those as intended settings until runtime evidence confirms them.

| Entry | Workspace |
| --- | --- |
| `/` | Portal selection |
| `/staff/*` | Reception, Nursing, and Checkout, selected from verified staff role assignments |
| `/admin/*` | Doctor approvals, doctor and staff management, and administrative billing |
| Doctor routes | Doctor dashboard, consultations, patient records, follow-ups, and directory |

Each portal maintains its own authentication flow. Backend JWT scope and role checks govern API access. Doctor patient-record access is also constrained by ownership and the authorized encounter context.

OPD starts with Reception registration or existing-patient check-in. Nursing claims a waiting encounter, saves draft intake, and hands it to the assigned Doctor. Handoff records a signed nursing snapshot and creates the Doctor queue entry. Doctor consultation signing finalizes the clinical record and makes checkout available. Billing handles invoices, payments, adjustments, and refunds on its existing contracts.

Reception already has an Overview, Patient Directory, Follow-ups, accessible check-in drawer, queue totals, and session-only recent check-ins. Directory totals come from the backend. An ambiguous check-in can be retried with the same request payload and key while the drawer session survives.
