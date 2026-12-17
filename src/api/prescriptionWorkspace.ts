import type { Prescription, PrescriptionItem } from "./clinicalOrders";

/** UI permissions; the backend continues to validate every write and version token. */
export type PrescriptionWorkspaceState = {
  loaded: boolean;
  canOrder: boolean;
  ambiguous: boolean;
  hasCurrent: boolean;
  draftCount: number;
  validDraft: boolean;
  drawerOpen: boolean;
  busy: boolean;
  itemCount: number;
  consultationSigned: boolean;
};

export function prescriptionWorkspaceActions(s: PrescriptionWorkspaceState) {
  const empty = !s.hasCurrent && s.draftCount === 0;
  const valid = s.draftCount === 1 && s.validDraft;
  const available = s.loaded && s.canOrder && !s.ambiguous && !s.busy && !s.drawerOpen;
  const showEdits = s.loaded && s.canOrder && !s.ambiguous && (empty || valid);
  const canEdit = available && showEdits;
  return {
    showEditor: valid || (empty && s.loaded && s.canOrder && !s.ambiguous),
    showEdits,
    canEdit,
    canAdd: canEdit && s.itemCount < 30,
    showUpdate: available && s.hasCurrent && s.draftCount === 0,
    showSign: available && valid && s.consultationSigned && s.itemCount > 0,
  };
}

export function draftMatches(base: Prescription, current: Prescription) {
  return base.status === "DRAFT" && current.status === "DRAFT" && Boolean(base.discardToken)
    && base.id === current.id && base.patientVisitId === current.patientVisitId
    && base.doctorId === current.doctorId && base.discardToken === current.discardToken;
}

export function changeMedicine(items: readonly PrescriptionItem[], index: number | null, item: PrescriptionItem) {
  if (index === null) return items.length < 30 ? [...items, item] : null;
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return null;
  return items.map((previous, i) => i === index ? item : previous);
}

/** The review displays only the relevant prescription. The confirmation snapshot
 * still contains all records for the version and concurrency checks. */
export function prescriptionReviewRecords<T extends { status: string }>(
  records: readonly T[] | undefined, current: T | undefined, versionProblem: boolean,
): readonly T[] | undefined {
  if (!records || versionProblem) return records;
  const drafts = records.filter(record => record.status === "DRAFT");
  return drafts.length ? drafts : current ? [current] : [];
}
