import { staffAuthenticatedFetch } from "../auth/staffSession";
import { API_BASE_URL } from "../config/api";
import { ReceptionRequestError } from "./receptionCheckInAttempt";
import { receptionDirectoryQueryString, type ReceptionDirectoryQuery } from "./receptionDirectoryQuery";

export type ReceptionPatient = {
  patientId: number;
  fullName: string;
  age: number;
  gender: string;
  mobileNumber: string;
  email: string | null;
  registeredVisitDate: string;
};

export type ReceptionDirectoryPatient = {
  patientId: number;
  fullName: string;
  age: number | null;
  gender: string | null;
  mobileNumber: string | null;
  registeredVisitDate: string | null;
};
export type ReceptionDirectoryPage = {
  records: ReceptionDirectoryPatient[];
  totalElements: number;
  totalPages: number;
  page: number;
  totalRegistered: number;
};

export type ReceptionDoctor = { doctorId: number; fullName: string; specialization: string | null };
export const receptionVisitStages = {
  NURSING_WAITING: "Waiting for nursing",
  NURSING_CLAIMED: "Nursing intake claimed",
  DOCTOR_WAITING: "Waiting for doctor",
  CONSULTATION: "Consultation in progress or on hold",
  CHECKOUT: "Pending checkout",
  REVIEW_REQUIRED: "Needs administrator review",
} as const;
export type ReceptionVisitStage = keyof typeof receptionVisitStages;
export type ReceptionCheckInPreview = {
  patientId: number;
  doctorId: number;
  doctorAvailable: boolean;
  latestVisitDate: string | null;
  openAttendances?: { attendanceRootVisitId: number; activeVisitId: number; visitNumber: number | null; doctorName: string }[];
  unfinishedVisits: { visitId: number; visitNumber: number | null; visitDate: string | null; stage: ReceptionVisitStage }[];
};
export type ReceptionFollowUp = { followUpId: number; followUpDate: string };
export type ReceptionFollowUpLifecycle = { followUpId:number; patientId:number; patientName:string; originalVisitId:number; checkedInVisitId:number|null; assignedDoctorId:number|null; assignedDoctorName:string|null; followUpDate:string; status:string; checkedInAt:string|null; startedAt:string|null; completedAt:string|null; cancelledAt:string|null; cancellationReason:string|null; missedAt:string|null; missedReason:string|null };
export type ReceptionQueueSummary = { waitingForNursing: number; emergencyWaiting: number };
export type NewPatientDraft = {
  fullName: string;
  age: number;
  gender: "Male" | "Female" | "Other";
  visitDate: string;
  phone: string;
  email?: string;
};
export type CheckInPayload = {
  encounterType: "NEW" | "FOLLOW_UP";
  assignedDoctorId: number;
  requestKey: string;
  patientId?: number;
  newPatient?: NewPatientDraft;
  followUpId?: number;
  attendanceRootVisitId?: number;
  patientReportedComplaints?: string;
  emergencyPriority: boolean;
  emergencyNote?: string;
};
export type CheckInResult = {
  patientId: number;
  patientName: string;
  visitId: number;
  visitNumber: number;
  encounterType: "NEW" | "FOLLOW_UP";
  assignedDoctorId: number;
  assignedDoctorName: string;
  visitDate: string;
  emergencyPriority: boolean;
  sourceFollowUpId: number | null;
  nursingQueueStatus: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await staffAuthenticatedFetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    let message = response.status === 422 && path === "/api/reception/check-ins"
      ? "Check-in was not accepted. Check whether this patient has an unfinished visit with the selected Doctor, or whether the Doctor is still available. If neither applies, contact the administrator. No new visit was confirmed."
      : `Reception request failed (HTTP ${response.status}).`;
    let code: string | undefined;
    try {
      const body = await response.json() as { detail?: string; message?: string; code?: unknown };
      if (body.code === "DOCTOR_UNAVAILABLE" || body.code === "UNFINISHED_VISIT") code = body.code;
      const reason = [body.detail, body.message].find((value) =>
        typeof value === "string" && value.trim() && !/^unprocessable (?:entity|content)$/i.test(value.trim()));
      if (reason) message = reason.trim();
    } catch { /* Keep the safe status-only message. */ }
    throw new ReceptionRequestError(response.status, message, code);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

export const searchReceptionPatients = (query: string) =>
  request<ReceptionPatient[]>(`/api/reception/patients?query=${encodeURIComponent(query)}`);
export const getReceptionPatientDirectory = (filters: ReceptionDirectoryQuery, signal?: AbortSignal) =>
  request<ReceptionDirectoryPage>(`/api/reception/patients/directory?${receptionDirectoryQueryString(filters)}`, { signal });
export const getReceptionDoctors = () => request<ReceptionDoctor[]>("/api/reception/doctors");
export const getScheduledFollowUps = (patientId: number, signal?: AbortSignal) =>
  request<ReceptionFollowUp[]>(`/api/reception/patients/${patientId}/scheduled-follow-ups`, { signal });

export async function getReceptionCheckInPreview(patientId: number, doctorId: number, signal?: AbortSignal) {
  const preview = await request<ReceptionCheckInPreview>(`/api/reception/patients/${patientId}/check-in-preview?doctorId=${doctorId}`, { signal });
  // Reject incomplete or mismatched data rather than showing false eligibility.
  if (!preview || preview.patientId !== patientId || preview.doctorId !== doctorId
      || typeof preview.doctorAvailable !== "boolean" || !Array.isArray(preview.unfinishedVisits)
      || (preview.latestVisitDate !== null && typeof preview.latestVisitDate !== "string")
      || preview.unfinishedVisits.some(visit => !visit || !Number.isSafeInteger(visit.visitId)
        || visit.visitId <= 0 || !Object.prototype.hasOwnProperty.call(receptionVisitStages, visit.stage))) {
    throw new Error("The server did not confirm visit availability.");
  }
  if (preview.openAttendances !== undefined && (!Array.isArray(preview.openAttendances)
      || preview.openAttendances.some(item => !item || !Number.isSafeInteger(item.attendanceRootVisitId)
        || item.attendanceRootVisitId <= 0 || !Number.isSafeInteger(item.activeVisitId)
        || item.activeVisitId <= 0 || typeof item.doctorName !== "string"))) {
    throw new Error("The server did not confirm clinic attendance availability.");
  }
  return preview;
}
export const getReceptionQueueSummary = () => request<ReceptionQueueSummary>("/api/reception/queue-summary");
export const getReceptionFollowUps = (status?:string, signal?: AbortSignal) => request<ReceptionFollowUpLifecycle[]>(`/api/reception/follow-ups${status?`?status=${encodeURIComponent(status)}`:""}`, { signal });
export const cancelReceptionFollowUp = (id:number,reason:string) => request<ReceptionFollowUpLifecycle>(`/api/reception/follow-ups/${id}/cancel`,{method:"PUT",body:JSON.stringify({reason})});
export const markReceptionFollowUpMissed = (id:number,reason:string) => request<ReceptionFollowUpLifecycle>(`/api/reception/follow-ups/${id}/missed`,{method:"PUT",body:JSON.stringify({reason})});
export const createReceptionCheckIn = (payload: CheckInPayload) =>
  request<CheckInResult>("/api/reception/check-ins", { method: "POST", body: JSON.stringify(payload) });


export type CheckInReceipt = Pick<CheckInResult,
  "patientName" | "visitId" | "visitNumber" | "assignedDoctorName" | "nursingQueueStatus">;

export async function getReceptionCheckInReceipt(requestKey: string, signal?: AbortSignal) {
  const receipt = await request<CheckInReceipt>("/api/reception/check-ins/receipt", {
    method: "POST",
    body: JSON.stringify({ requestKey }),
    signal,
  });
  if (!receipt || !Number.isSafeInteger(receipt.visitId) || receipt.visitId <= 0
      || !Number.isSafeInteger(receipt.visitNumber) || receipt.visitNumber <= 0
      || !receipt.patientName?.trim() || !receipt.assignedDoctorName?.trim()
      || !["WAITING", "CLAIMED", "HANDED_OFF"].includes(receipt.nursingQueueStatus)) {
    throw new Error("Check-in receipt could not be confirmed.");
  }
  return receipt;
}
