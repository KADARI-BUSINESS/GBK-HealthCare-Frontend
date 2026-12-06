import type { CheckInResult } from "../../api/reception";

export type CheckInDetails = {
  confirmedAt: string;
  age?: number;
  gender?: string;
};

export type RecentCheckIn = CheckInDetails & Pick<CheckInResult,
  "visitId" | "patientId" | "patientName" | "assignedDoctorName" | "encounterType" | "emergencyPriority" | "nursingQueueStatus"
>;

export function addRecentCheckIn(
  recent: RecentCheckIn[],
  result: CheckInResult,
  details: CheckInDetails,
): RecentCheckIn[] {
  if (!Number.isSafeInteger(result.visitId) || result.visitId <= 0 || recent.some((entry) => entry.visitId === result.visitId)) {
    return recent;
  }

  return [{
    visitId: result.visitId,
    patientId: result.patientId,
    patientName: result.patientName,
    assignedDoctorName: result.assignedDoctorName,
    encounterType: result.encounterType,
    emergencyPriority: result.emergencyPriority,
    nursingQueueStatus: result.nursingQueueStatus,
    age: details.age,
    gender: details.gender,
    confirmedAt: details.confirmedAt,
  }, ...recent].slice(0, 20);
}
