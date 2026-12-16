import type { ReceptionFollowUpLifecycle } from "../../api/reception";
import { matchesScheduleSearch } from "../followUpSchedule";

export const receptionFollowUpStatuses = {
  SCHEDULED: "Scheduled",
  CHECKED_IN: "Checked in",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  MISSED: "Missed",
};

const clinicCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export function receptionClinicDate(now = new Date()) {
  const parts = clinicCalendar.formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function parseFollowUpDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function followUpActions(
  row: Pick<ReceptionFollowUpLifecycle, "followUpId" | "status" | "checkedInVisitId" | "followUpDate" | "patientId">,
  today: string,
) {
  const open = row.status === "SCHEDULED" && row.checkedInVisitId === null;
  const due: "overdue" | "today" | "upcoming" | null = open && parseFollowUpDate(row.followUpDate)
    ? row.followUpDate < today ? "overdue" : row.followUpDate === today ? "today" : "upcoming"
    : null;
  const validFollowUpId = Number.isSafeInteger(row.followUpId) && row.followUpId > 0;
  return {
    due,
    canCheckIn: due !== null && validFollowUpId && Number.isSafeInteger(row.patientId) && row.patientId > 0,
    canCancel: due !== null && validFollowUpId,
    canMarkMissed: validFollowUpId && due === "overdue",
  };
}

export function searchLoadedFollowUps(rows: ReceptionFollowUpLifecycle[], query: string) {
  return rows.filter(row => matchesScheduleSearch(query, row.patientName || "", [row.patientId, row.followUpId, row.originalVisitId, row.checkedInVisitId]));
}
