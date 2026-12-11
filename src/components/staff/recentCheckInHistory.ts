import type { CheckInReceipt, CheckInResult } from "../../api/reception";

export type CheckInDetails = {
  confirmedAt: string;
  age?: number;
  gender?: string;
};

type CheckInSummary = CheckInReceipt & Partial<Pick<CheckInResult, "patientId" | "encounterType" | "emergencyPriority">>;

export type RecentCheckIn = CheckInDetails & Omit<CheckInSummary, "visitNumber">;

export function addRecentCheckIn(
  recent: RecentCheckIn[],
  result: CheckInSummary,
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

export function receptionQueueStatusLabel(status: string | undefined) {
  switch (status) {
    case "WAITING":
    case "WAITING_FOR_NURSING": return "Waiting for nursing";
    case "CLAIMED": return "Claimed";
    case "HANDED_OFF": return "Handed off";
    default: return status?.trim();
  }
}
