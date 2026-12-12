import { staffAuthenticatedFetch } from "../auth/staffSession";
import { API_BASE_URL } from "../config/api";

export type StaffOpdItem = {
  visitId: number;
  patientId: number;
  patientName: string;
  visitDate: string | null;
  assignedDoctorName: string | null;
  stage: "intake" | "waiting" | "consultation" | "checkout";
  status: string;
  emergencyPriority: boolean;
  checkInTimestamp: string | null;
  waitingSourceTimestamp: string | null;
  action: "OPEN_OPD_QUEUE" | "OPERATIONAL_STATUS" | "OPEN_BILLING";
};

export type StaffOpdOverview = {
  snapshot: {
    clinicDate: string;
    timezone: string;
    snapshotTimestamp: string;
    authorizedScope: string;
    pagination: {
      page: number;
      size: number;
      returnedElements: number;
      hasMore: boolean;
      truncated: boolean;
    };
  };
  summary: {
    todaysVisits: number;
    waitingForDoctor: number;
    withDoctor: number;
    completedCheckout: number;
  };
  flow: {
    intake: StaffOpdItem[];
    waiting: StaffOpdItem[];
    consultation: StaffOpdItem[];
    checkout: StaffOpdItem[];
  };
  reconciliationRequiredCount: number;
};

export class StaffOpdApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "StaffOpdApiError";
  }
}

export async function getStaffOpdOverview(signal?: AbortSignal) {
  const response = await staffAuthenticatedFetch(`${API_BASE_URL}/api/staff/opd/overview`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    let message = `Staff OPD overview failed (HTTP ${response.status}).`;
    try {
      const body = await response.json() as { message?: string; detail?: string };
      message = body.detail || body.message || message;
    } catch { /* Keep the safe status-only message. */ }
    throw new StaffOpdApiError(response.status, message);
  }
  return await response.json() as StaffOpdOverview;
}
