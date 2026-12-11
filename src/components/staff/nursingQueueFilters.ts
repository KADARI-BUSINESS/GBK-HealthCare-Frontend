import type { NursingQueueItem } from "../../api/nursing";

export type NursingPriorityFilter = "all" | "emergency" | "routine" | "mine";

export type NursingQueueFilters = {
  search: string;
  priority: NursingPriorityFilter;
  assignedDoctor: string;
};

export function filterNursingQueue(
  rows: NursingQueueItem[],
  staffId: number,
  filters: NursingQueueFilters,
) {
  const search = filters.search.trim().toLocaleLowerCase();

  return rows.filter((row) => {
    if (search && ![
      row.patientName,
      String(row.patientId),
      String(row.patientVisitId),
    ].some((value) => value.toLocaleLowerCase().includes(search))) return false;

    if (filters.priority === "emergency" && !row.emergencyPriority) return false;
    if (filters.priority === "routine" && row.emergencyPriority) return false;
    if (filters.priority === "mine" && row.claimedByStaffId !== staffId) return false;

    if (filters.assignedDoctor === "unassigned" && row.assignedDoctorId !== null) return false;
    if (filters.assignedDoctor !== "all" && filters.assignedDoctor !== "unassigned"
      && String(row.assignedDoctorId) !== filters.assignedDoctor) return false;

    return true;
  });
}
