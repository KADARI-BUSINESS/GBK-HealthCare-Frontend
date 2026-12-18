import type { ScheduledFollowUp } from "./nextFollowUp";
import type { Investigation, Prescription, Referral } from "./clinicalOrders";

export type ConsultationReviewSnapshot = {
  queueEntryId: number; patientVisitId: number;
  notesToken: string; reviewToken: string;
  prescriptions: Prescription[]; investigations: Investigation[]; referrals: Referral[];
};

export function isWorkflowToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function requireNotesToken(token: unknown): string {
  if (!isWorkflowToken(token)) throw new Error("Saved clinical notes could not be verified. Reopen the encounter using the updated application.");
  return token;
}

// A new review must never replace the token of the saved notes originally
// loaded into the local editor. That would let a stale tab overwrite new notes.
export function verifyConsultationReview(payload: unknown, queueEntryId: number, patientVisitId: number, expectedNotesToken: unknown): ConsultationReviewSnapshot {
  const expected = requireNotesToken(expectedNotesToken);
  if (payload == null || typeof payload !== "object") throw new Error("Clinical review unavailable.");
  const review = payload as Partial<ConsultationReviewSnapshot>;
  if (review.queueEntryId !== queueEntryId || review.patientVisitId !== patientVisitId || !isWorkflowToken(review.reviewToken) || !isWorkflowToken(review.notesToken))
    throw new Error("Clinical review could not be verified for this encounter.");
  if (review.notesToken !== expected)
    throw new Error("Saved clinical notes changed. Return to editing, preserve your unsaved text if needed, then reopen the encounter and reconcile the latest notes.");
  if (!Array.isArray(review.prescriptions) || !Array.isArray(review.investigations) || !Array.isArray(review.referrals)
      || [...review.prescriptions, ...review.investigations, ...review.referrals].some(order => !order || order.patientVisitId !== patientVisitId))
    throw new Error("Clinical orders could not be verified for this visit.");
  return review as ConsultationReviewSnapshot;
}

function validDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export function readVisitFollowUps(payload: unknown, visitId: number, patientId: number): ScheduledFollowUp[] {
  if (!Array.isArray(payload) || payload.some(f => !f || f.visitId !== visitId || f.patientId !== patientId
      || !Number.isSafeInteger(f.id) || f.id < 1 || !validDate(f.followUpDate)
      || (f.checkedInVisitId != null && (!Number.isSafeInteger(f.checkedInVisitId) || f.checkedInVisitId < 1))
      || !["SCHEDULED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "MISSED"].includes(f.status)
      || (f.followUpNotes != null && typeof f.followUpNotes !== "string"))) {
    throw new Error("Follow-up records could not be verified for this visit.");
  }
  return payload as ScheduledFollowUp[];
}

export function nextFollowUpState(rows: readonly ScheduledFollowUp[]) {
  const active = rows.filter(f => ["SCHEDULED", "CHECKED_IN", "IN_PROGRESS"].includes(f.status));
  if (active.length === 1 && active[0].status === "SCHEDULED" && active[0].checkedInVisitId == null && !rows.some(f => f.status === "COMPLETED")) {
    return { scheduled: active[0], blocked: "" };
  }
  if (active.length || rows.some(f => f.status === "COMPLETED")) {
    return { scheduled: null, blocked: "A follow-up exists for this visit. Review its status or reschedule it in Patient Records." };
  }
  return { scheduled: null, blocked: "" };
}
