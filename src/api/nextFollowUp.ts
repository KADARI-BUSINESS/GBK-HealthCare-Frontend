import { API_BASE_URL } from "../config/api";
import { authenticatedFetch } from "../auth/session";
import { clinicCalendarDate } from "../components/common/clinicCalendarDate";
import { readVisitFollowUps } from "./clinicalWorkflow";

export type FollowUpPlan = { enabled: boolean; date: string; notes: string };
export const emptyFollowUpPlan: FollowUpPlan = { enabled: false, date: "", notes: "" };
export type ScheduledFollowUp = { id: number; visitId: number; patientId: number; followUpDate: string; followUpNotes: string | null; status: string; checkedInVisitId?: number | null };

export function followUpPlanError(plan: FollowUpPlan, today: string): string {
  if (!plan.enabled) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.date) || plan.date < today) return "Choose today or a future follow-up date.";
  const date = new Date(plan.date + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== plan.date) return "Choose a valid follow-up date.";
  if (plan.notes.length > 2000) return "Follow-up notes must be at most 2,000 characters.";
  return "";
}

export function dateAfterClinicDays(today: string, days: number): string {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function scheduleNextFollowUp(visitId: number, patientId: number, plan: FollowUpPlan): Promise<ScheduledFollowUp> {
  const invalid = followUpPlanError(plan, clinicCalendarDate());
  if (!plan.enabled || invalid) throw new Error(invalid || "Choose a follow-up first.");
  const response = await authenticatedFetch(`${API_BASE_URL}/api/visits/${visitId}/next-follow-up`, {
    method: "PUT",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ followUpDate: plan.date, followUpNotes: plan.notes.trim() }),
  });
  if (!response.ok) {
    if (response.status === 409) throw new Error("A follow-up may already exist or the visit is not eligible. Review the signed visit in Patient Records before scheduling another.");
    throw new Error(`Follow-up was not confirmed (HTTP ${response.status}). Retry the same plan.`);
  }
  const data = await response.json() as ScheduledFollowUp;
  if (!Number.isSafeInteger(data.id) || data.id < 1 || data.visitId !== visitId || data.patientId !== patientId
      || data.status !== "SCHEDULED" || data.followUpDate !== plan.date || (data.followUpNotes ?? "").trim() !== plan.notes.trim()) {
    throw new Error("The server did not confirm the expected follow-up. Retry the same plan or review Patient Records.");
  }
  return data;
}


export async function getVisitFollowUps(visitId: number, patientId: number): Promise<ScheduledFollowUp[]> {
  const response = await authenticatedFetch(`${API_BASE_URL}/api/visits/${visitId}/follow-ups`, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Could not verify the saved follow-up. Reopen the visit or use Patient Records.");
  return readVisitFollowUps(await response.json(), visitId, patientId);
}
