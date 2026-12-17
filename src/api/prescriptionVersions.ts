import type { Prescription } from "./clinicalOrders";

export function resolvePrescriptionVersions(history: readonly Prescription[]) {
  const signed = history.filter(p => p.status === "SIGNED").sort((a, b) => a.revision - b.revision);
  let current: Prescription | undefined;
  for (const p of signed) {
    if (!p.id || !p.signedAt || p.revision < 1
      || (current ? p.supersedesPrescriptionId !== current.id || p.revision <= current.revision
        || p.doctorId !== current.doctorId || p.patientVisitId !== current.patientVisitId
        : p.supersedesPrescriptionId !== null)) {
      return { current: undefined, ambiguous: true };
    }
    current = p;
  }
  return { current, ambiguous: false };
}

export function prescriptionVersionLabel(p: Prescription, history: readonly Prescription[]) {
  if (p.status === "DRAFT") return "DRAFT";
  if (p.status === "DISCARDED") return "DISCARDED";
  const { current, ambiguous } = resolvePrescriptionVersions(history);
  return ambiguous ? "SIGNED · CURRENT UNVERIFIED" : current?.id === p.id ? "CURRENT SIGNED" : "SUPERSEDED";
}

export function canSignDraft(p: Prescription, history: readonly Prescription[]) {
  const { current, ambiguous } = resolvePrescriptionVersions(history);
  return p.status === "DRAFT" && Boolean(p.discardToken) && !ambiguous
    && history.filter(x => x.status === "DRAFT").length === 1
    && (current ? p.supersedesPrescriptionId === current.id && p.revision > current.revision
      && p.doctorId === current.doctorId && p.patientVisitId === current.patientVisitId
      : p.supersedesPrescriptionId === null);
}
