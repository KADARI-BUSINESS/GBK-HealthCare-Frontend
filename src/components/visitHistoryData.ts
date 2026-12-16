export type VisitNursingIntake = {
  recordId: number;
  sharedVitalsOrigin?: import("../api/nursing").SharedVitalsOrigin | null;
  revision: number;
  recordedAt: string;
  signedAt: string | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  pulseRate: number | null;
  temperatureC: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  heightCm: number | null;
  weightKg: number | null;
  bmi: number | null;
  allergies: string | null;
  medicationReconciliation: string | null;
  nursingNotes: string | null;
};

export type VisitClinicalHistory = {
  patientReportedComplaints: string | null;
  consultationStatus: string | null;
  assessment: string | null;
  doctorNotes: string | null;
  checkoutStatus: string | null;
  nursingIntake: VisitNursingIntake | null;
  nurseName: string | null;
  nursingIntakePending: boolean;
  prescriptions: { id: number; patientVisitId: number; revision: number; notes: string | null; signedAt: string | null; items: {
    id: number; medicineName: string; dosage: string; route: string; frequency: string; duration: string | null;
    quantity: number | null; instructions: string | null; startDate: string | null;
  }[] }[];
  investigations: { id: number; patientVisitId: number; name: string; status: string; type: string; indication: string | null }[];
};

type VisitMeasurements = {
  clinicalHistory?: VisitClinicalHistory;
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  pulseRate?: number | null;
  temperature?: number | null;
  spo2?: number | null;
};

export function recordedVisitVitals(visit: VisitMeasurements) {
  const intake = visit.clinicalHistory?.nursingIntake;
  if (intake) return {
    systolic: intake.bpSystolic, diastolic: intake.bpDiastolic, pulse: intake.pulseRate,
    temperature: intake.temperatureC == null ? null : Number((intake.temperatureC * 1.8 + 32).toFixed(1)),
    oxygen: intake.oxygenSaturation, respiration: intake.respiratoryRate,
    height: intake.heightCm, weight: intake.weightKg, bmi: intake.bmi,
  };
  return {
    systolic: visit.bpSystolic, diastolic: visit.bpDiastolic, pulse: visit.pulseRate,
    temperature: visit.temperature, oxygen: visit.spo2, respiration: null, height: null, weight: null, bmi: null,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}
const nullableString = (value: unknown) => value === null || typeof value === "string";
const numberOrNull = (value: unknown) => value === null || typeof value === "number" && Number.isFinite(value);

export function isVisitClinicalHistory(value: unknown, visitId: number): value is VisitClinicalHistory {
  if (!isObject(value) || typeof value.nursingIntakePending !== "boolean") return false;
  const intake = value.nursingIntake;
  if (!["patientReportedComplaints", "consultationStatus", "assessment", "doctorNotes", "checkoutStatus", "nurseName"]
    .every(key => nullableString(value[key]))) return false;
  if (intake !== null && (!isObject(intake) || !Number.isSafeInteger(intake.recordId) || !Number.isSafeInteger(intake.revision)
    || typeof intake.recordedAt !== "string"
    || !["signedAt", "allergies", "medicationReconciliation", "nursingNotes"].every(key => nullableString(intake[key]))
    || !["bpSystolic", "bpDiastolic", "pulseRate", "temperatureC", "respiratoryRate", "oxygenSaturation", "heightCm", "weightKg", "bmi"]
      .every(key => numberOrNull(intake[key])))) return false;
  return Array.isArray(value.prescriptions) && value.prescriptions.every(p => isObject(p) && p.patientVisitId === visitId
    && Number.isSafeInteger(p.id) && Number.isSafeInteger(p.revision) && nullableString(p.notes) && nullableString(p.signedAt)
    && Array.isArray(p.items) && p.items.every(item => isObject(item) && Number.isSafeInteger(item.id)
      && ["medicineName", "dosage", "route", "frequency"].every(key => typeof item[key] === "string")
      && ["duration", "instructions", "startDate"].every(key => nullableString(item[key])) && numberOrNull(item.quantity)))
    && Array.isArray(value.investigations) && value.investigations.every(order => isObject(order) && order.patientVisitId === visitId
      && Number.isSafeInteger(order.id) && ["name", "status", "type"].every(key => typeof order[key] === "string") && nullableString(order.indication));
}
