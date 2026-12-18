import type { Prescription } from "./clinicalOrders";
import type { DoctorConsultation, ConsultationAddendum, NursingIntake } from "./doctorOpd";

export type QueueSummary = { clinicDate: string; signedToday: number; checkoutCompletedToday: number };

export function readQueueSummary(payload: unknown): QueueSummary {
  if (payload === null || typeof payload !== "object") throw new Error("Queue totals unavailable.");
  const p = payload as Partial<QueueSummary>;
  if (typeof p.clinicDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.clinicDate)
    || typeof p.signedToday !== "number" || !Number.isSafeInteger(p.signedToday) || p.signedToday < 0
    || typeof p.checkoutCompletedToday !== "number" || !Number.isSafeInteger(p.checkoutCompletedToday) || p.checkoutCompletedToday < 0) {
    throw new Error("Queue totals unavailable.");
  }
  return { clinicDate: p.clinicDate, signedToday: p.signedToday, checkoutCompletedToday: p.checkoutCompletedToday };
}

export function verifyPrintableConsultation(
  queueEntryId: number, patientVisitId: number,
  consultation: DoctorConsultation, addenda: readonly ConsultationAddendum[],
) {
  if (!consultation || consultation.queueEntryId !== queueEntryId || consultation.patientVisitId !== patientVisitId
    || consultation.consultationStatus !== "SIGNED" || !consultation.signedAt
    || !Array.isArray(addenda) || addenda.some(a => !a || a.patientVisitId !== patientVisitId || !a.createdAt || typeof a.text !== "string")) {
    throw new Error("The signed clinical record could not be verified. Reopen the encounter and try again.");
  }
  return { consultation, addenda };
}

export function verifyPrintablePrescription(patientVisitId: number, prescriptionId: number, history: readonly Prescription[]) {
  if (!Array.isArray(history) || history.some(p => !p || p.patientVisitId !== patientVisitId)) {
    throw new Error("Prescription history could not be verified for this visit.");
  }
  const matching = history.filter(p => p.id === prescriptionId);
  if (matching.length !== 1 || matching[0].status !== "SIGNED" || !matching[0].signedAt
    || !Array.isArray(matching[0].items) || matching[0].items.length === 0) {
    throw new Error("Signed prescription could not be verified.");
  }
  return matching[0];
}

export function verifiedNursingHandoff(patientVisitId: number, handoff: NursingIntake | null): NursingIntake | null {
  if (!handoff || handoff.patientVisitId !== patientVisitId || handoff.intake?.recordState !== "HANDED_OFF" || !handoff.intake.signedAt) return null;
  return handoff;
}
