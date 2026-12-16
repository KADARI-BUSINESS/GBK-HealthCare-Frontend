export type FollowUpScheduleFilter = "all" | "today" | "upcoming" | "overdue" | "checked_in" | "in_progress" | "completed" | "cancelled" | "missed" | "scheduled";
export type ScheduleRecord = { status: string; checkedInVisitId?: number | null; followUpDate: string };
export const scheduleFilters: {value: FollowUpScheduleFilter; label: string}[] = [
  {value:"all",label:"All follow-ups"}, {value:"today",label:"Due today"}, {value:"upcoming",label:"Upcoming"},
  {value:"overdue",label:"Overdue"}, {value:"checked_in",label:"Checked in"}, {value:"in_progress",label:"In progress"},
  {value:"completed",label:"Completed"}, {value:"cancelled",label:"Cancelled"}, {value:"missed",label:"Missed"}, {value:"scheduled",label:"All scheduled"},
];
export const scheduleCards = scheduleFilters.filter(item => ["today","upcoming","overdue","checked_in","in_progress","completed"].includes(item.value));
export function effectiveFollowUpStatus(record: ScheduleRecord): string {
  // Arrival may be recorded by linkage while the persisted clinical state remains SCHEDULED.
  return record.status === "SCHEDULED" && record.checkedInVisitId != null ? "CHECKED_IN" : record.status;
}
export function isValidScheduleDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export function matchesScheduleFilter(record: ScheduleRecord, filter: FollowUpScheduleFilter, today: string): boolean {
  const status = effectiveFollowUpStatus(record);
  if (filter === "all") return true;
  if (filter === "today" || filter === "overdue" || filter === "upcoming") {
    if (status !== "SCHEDULED" || !isValidScheduleDate(record.followUpDate)) return false;
    return filter === "today" ? record.followUpDate === today : filter === "overdue" ? record.followUpDate < today : record.followUpDate > today;
  }
  return status === filter.toUpperCase();
}
export function compareScheduleDates(a: ScheduleRecord, b: ScheduleRecord, filter: FollowUpScheduleFilter): number {
  return ["completed","cancelled","missed"].includes(filter) ? b.followUpDate.localeCompare(a.followUpDate) : a.followUpDate.localeCompare(b.followUpDate);
}
export function matchesScheduleSearch(query: string, name: string, ids: (number | null | undefined)[]): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const idTerm = term.replace(/^#/, "");
  if (/^\d+$/.test(idTerm)) return ids.some(id => id != null && String(id) === idTerm);
  return name.toLowerCase().includes(term);
}
export function schedulePresetDate(today: string, days: number) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
export function validateRescheduleDate(date: string, today: string) {
  return isValidScheduleDate(date) && date >= today;
}
export function followUpActionError(status: number, action: "reschedule" | "cancel" | "missed" | "schedule") {
  if (status === 401) return "Your session may have expired. Sign in again and review the appointment.";
  if (status === 403 || status === 404) return "This follow-up is unavailable or you no longer have access. Refresh the schedule.";
  if (status === 409) return "The follow-up may have changed or is already linked to a visit. Refresh before trying again.";
  if (status === 400 || status === 422) return action === "reschedule" || action === "schedule" ? "Check the review date and notes. Choose today or a future date, then refresh if the appointment has changed." : "Check the reason and appointment status. Refresh before trying again.";
  return "The server did not confirm the change. Refresh the schedule before retrying.";
}
