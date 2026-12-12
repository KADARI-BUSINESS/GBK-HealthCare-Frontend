import type { CheckoutQueueItem } from "../../api/billing";
import type { NursingQueueItem } from "../../api/nursing";
import type { ReceptionFollowUpLifecycle } from "../../api/reception";

export type FlowStage = "intake" | "waiting" | "consultation" | "checkout";

type FlowIdentity = {
  visitId: number;
  name: string;
  doctor: string | null;
};

export type FlowVisit = FlowIdentity & (
  | { stage: "intake"; status: "Waiting for nursing" | "Nursing intake claimed"; emergency: boolean; elapsed: number | null }
  | { stage: "checkout"; status: "Pending checkout" }
);

export const OVERVIEW_FRESH_MS = 120_000;

function isVisitId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

function hasIdentity(row: NursingQueueItem | CheckoutQueueItem) {
  return row && isVisitId(row.patientVisitId) && typeof row.patientName === "string" && row.patientName.trim().length > 0
    && (row.assignedDoctorName == null || typeof row.assignedDoctorName === "string");
}

export function readNursingFlow(rows: NursingQueueItem[]): FlowVisit[] {
  if (!Array.isArray(rows) || !rows.every((row) => hasIdentity(row) && (row.status === "WAITING" || row.status === "CLAIMED"))) {
    throw new Error("Invalid Nursing queue");
  }

  return rows.map((row) => ({
    stage: "intake",
    visitId: row.patientVisitId,
    name: row.patientName,
    doctor: row.assignedDoctorName,
    status: row.status === "WAITING" ? "Waiting for nursing" : "Nursing intake claimed",
    emergency: row.emergencyPriority === true,
    elapsed: Number.isFinite(row.waitingSeconds) && row.waitingSeconds >= 0 ? row.waitingSeconds : null,
  }));
}

export function readCheckoutFlow(rows: CheckoutQueueItem[]): FlowVisit[] {
  if (!Array.isArray(rows) || !rows.every((row) => hasIdentity(row) && row.consultationStatus === "SIGNED" && row.checkoutStatus === "PENDING")) {
    throw new Error("Invalid Checkout queue");
  }

  return rows.map((row) => ({
    stage: "checkout",
    visitId: row.patientVisitId,
    name: row.patientName,
    doctor: row.assignedDoctorName,
    status: "Pending checkout",
  }));
}

export function mergeOverviewFlow(intake: readonly FlowVisit[], checkout: readonly FlowVisit[]) {
  const byVisit = new Map<number, FlowVisit>();
  // A confirmed signed visit pending checkout takes precedence over an earlier intake snapshot.
  for (const visit of [...intake, ...checkout]) byVisit.set(visit.visitId, visit);
  return [...byVisit.values()];
}

type FollowUpAppointment = Pick<ReceptionFollowUpLifecycle, "followUpId" | "followUpDate" | "status">;
const followUpStatuses = new Set(["SCHEDULED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "MISSED"]);

export function readFollowUpAppointments(rows: ReceptionFollowUpLifecycle[]): FollowUpAppointment[] {
  if (!Array.isArray(rows) || !rows.every((row) => row && isVisitId(row.followUpId)
    && typeof row.followUpDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.followUpDate)
    && followUpStatuses.has(row.status))) {
    throw new Error("Invalid Reception follow-ups");
  }

  return rows.map(({ followUpId, followUpDate, status }) => ({ followUpId, followUpDate, status }));
}

export function countOverviewFollowUps(rows: readonly FollowUpAppointment[], clinicDate: string) {
  return new Set(rows.filter((row) => row.followUpDate === clinicDate && row.status !== "CANCELLED" && row.status !== "MISSED")
    .map((row) => row.followUpId)).size;
}

export function readStaffOpdOverview(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Invalid Staff OPD overview");
  const snapshot = (value as { snapshot?: unknown }).snapshot;
  const summary = (value as { summary?: unknown }).summary;
  const flow = (value as { flow?: unknown }).flow;
  if (!snapshot || typeof snapshot !== "object" || !summary || typeof summary !== "object"
    || !flow || typeof flow !== "object") throw new Error("Incomplete Staff OPD overview");
  const metric = summary as Record<string, unknown>;
  for (const key of ["todaysVisits", "waitingForDoctor", "withDoctor", "completedCheckout"]) {
    if (!Number.isSafeInteger(metric[key]) || (metric[key] as number) < 0) throw new Error("Invalid Staff OPD metric");
  }
  for (const stage of ["intake", "waiting", "consultation", "checkout"]) {
    const items = (flow as Record<string, unknown>)[stage];
    if (!Array.isArray(items)) throw new Error("Invalid Staff OPD flow");
    const visitIds = new Set<number>();
    for (const item of items) {
      if (!item || typeof item !== "object") throw new Error("Invalid Staff OPD encounter");
      const row = item as Record<string, unknown>;
      if (!Number.isSafeInteger(row.visitId) || (row.visitId as number) <= 0
        || typeof row.patientName !== "string" || visitIds.has(row.visitId as number)
        || row.stage !== stage) throw new Error("Invalid Staff OPD encounter");
      visitIds.add(row.visitId as number);
    }
  }
  return value as import("../../api/staffOpd").StaffOpdOverview;
}
