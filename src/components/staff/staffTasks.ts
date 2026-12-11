import type { StaffRole } from "../../auth/staffSession";

export const staffTasks = [
  { id: "overview", label: "Overview", role: null, icon: "M3 3h7v7H3zm11 0h7v7h-7zm0 11h7v7h-7zM3 14h7v7H3z" },
  { id: "check-in", label: "Patient Check-in", role: "RECEPTION", icon: "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m17-13v6m-3-3h6M13.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
  { id: "opd-queue", label: "OPD Queue", role: "NURSE", icon: "M8 4H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 2h8v5H8zM8 12h8m-8 4h5" },
  { id: "directory", label: "Patient Directory", role: "RECEPTION", icon: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm10 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-8 8a5 5 0 0 1 10 0" },
  { id: "billing", label: "Billing & Checkout", role: "CHECKOUT", icon: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 9h18M7 15h3" },
  { id: "follow-ups", label: "Follow-ups", role: "RECEPTION", icon: "M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 10 2 2 4-4" },
] as const satisfies readonly { id: string; label: string; role: StaffRole | null; icon: string }[];

export type StaffTask = typeof staffTasks[number]["id"];
export type ReceptionTask = Extract<StaffTask, "check-in" | "directory" | "follow-ups">;

export function resolveStaffTask(requested: string | null, roles: readonly StaffRole[]): StaffTask {
  return staffTasks.find(({ id, role }) => id === requested && (role === null || roles.includes(role)))?.id ?? "overview";
}

export function isReceptionTask(task: StaffTask): task is ReceptionTask {
  return task === "check-in" || task === "directory" || task === "follow-ups";
}

export function staffTaskUrl(task: StaffTask) {
  const url = new URL(window.location.href);
  url.pathname = "/staff/dashboard";
  if (task === "overview") url.searchParams.delete("task");
  else url.searchParams.set("task", task);
  return url;
}
