import type { NursingIntake, NursingIntakeDraft } from "../../api/nursing";

export const emptyNursingDraft = (): NursingIntakeDraft => ({
  bpSystolic: null,
  bpDiastolic: null,
  pulseRate: null,
  temperatureC: null,
  respiratoryRate: null,
  oxygenSaturation: null,
  heightCm: null,
  weightKg: null,
  allergies: "",
  medicationReconciliation: "",
  nursingNotes: "",
});

export function draftFromIntake(record: NursingIntake): NursingIntakeDraft {
  return {
    bpSystolic: record.bpSystolic,
    bpDiastolic: record.bpDiastolic,
    pulseRate: record.pulseRate,
    temperatureC: record.temperatureC,
    respiratoryRate: record.respiratoryRate,
    oxygenSaturation: record.oxygenSaturation,
    heightCm: record.heightCm,
    weightKg: record.weightKg,
    allergies: record.allergies ?? "",
    medicationReconciliation: record.medicationReconciliation ?? "",
    nursingNotes: record.nursingNotes ?? "",
  };
}

export function sameNursingDraft(left: NursingIntakeDraft, right: NursingIntakeDraft) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function matchesNewNursingRevision(
  record: NursingIntake | undefined,
  expected: { queueEntryId: number; nurseStaffId: number; previousRevision: number; draft: NursingIntakeDraft },
) {
  return Boolean(record && Number.isSafeInteger(record.recordId) && record.recordId > 0
    && record.queueEntryId === expected.queueEntryId && record.nurseStaffId === expected.nurseStaffId
    && record.revision === expected.previousRevision + 1 && record.recordState === "DRAFT"
    && sameNursingDraft(draftFromIntake(record), expected.draft));
}
