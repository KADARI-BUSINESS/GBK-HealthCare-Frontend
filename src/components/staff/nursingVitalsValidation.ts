import type { NursingIntakeDraft } from "../../api/nursing";

export type NursingMeasurementKey = keyof Pick<NursingIntakeDraft,
  "bpSystolic" | "bpDiastolic" | "pulseRate" | "temperatureC" | "respiratoryRate" | "oxygenSaturation" | "heightCm" | "weightKg">;
export type NursingTemperatureUnit = "F" | "C";

type MeasurementRule = {
  label: string;
  min: number;
  max: number;
  maxDecimals: number;
  maxIntegerDigits: number;
  unit: string;
  integer?: boolean;
};

const measurementRules: Record<Exclude<NursingMeasurementKey, "temperatureC">, MeasurementRule> = {
  bpSystolic: { label: "Systolic BP", min: 40, max: 300, maxDecimals: 0, maxIntegerDigits: 3, unit: "mmHg", integer: true },
  bpDiastolic: { label: "Diastolic BP", min: 20, max: 200, maxDecimals: 0, maxIntegerDigits: 3, unit: "mmHg", integer: true },
  pulseRate: { label: "Pulse", min: 20, max: 250, maxDecimals: 0, maxIntegerDigits: 3, unit: "bpm", integer: true },
  respiratoryRate: { label: "Respiratory rate", min: 4, max: 80, maxDecimals: 0, maxIntegerDigits: 2, unit: "breaths/min", integer: true },
  oxygenSaturation: { label: "SpO₂", min: 1, max: 100, maxDecimals: 0, maxIntegerDigits: 3, unit: "%", integer: true },
  heightCm: { label: "Height", min: 20, max: 250, maxDecimals: 2, maxIntegerDigits: 3, unit: "cm" },
  weightKg: { label: "Weight", min: 0.5, max: 500, maxDecimals: 2, maxIntegerDigits: 3, unit: "kg" },
};

type MeasurementResult = { value: number | null; error: string | null };

function parseDecimal(raw: string, rule: MeasurementRule): MeasurementResult {
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (text.startsWith("-")) return { value: null, error: "Negative measurements are not accepted." };
  if (/[eE]/.test(text)) return { value: null, error: "Enter a standard decimal number; scientific notation is not supported." };
  if (text.length > 16) return { value: null, error: "This value contains too many digits." };
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
    return { value: null, error: "Enter a valid number using digits and a decimal point only." };
  }

  const [whole = "", fraction = ""] = text.split(".");
  const significantWhole = whole.replace(/^0+(?=\d)/, "");
  if (significantWhole.length > rule.maxIntegerDigits) {
    return { value: null, error: "This value contains too many digits." };
  }
  if (fraction.length > rule.maxDecimals) {
    return { value: null, error: `Use no more than ${rule.maxDecimals} decimal places.` };
  }

  const value = Number(text);
  if (!Number.isFinite(value)) return { value: null, error: "Enter a finite number." };
  if (rule.integer && !Number.isInteger(value)) return { value: null, error: "Enter a whole number." };
  if (value < rule.min || value > rule.max) {
    return { value: null, error: `Enter ${rule.label.toLowerCase()} from ${rule.min} to ${rule.max} ${rule.unit}.` };
  }
  return { value, error: null };
}

export function validateNursingMeasurement(
  key: NursingMeasurementKey,
  raw: string,
  temperatureUnit: NursingTemperatureUnit,
): MeasurementResult {
  if (key !== "temperatureC") return parseDecimal(raw, measurementRules[key]);

  const rule: MeasurementRule = temperatureUnit === "F"
    ? { label: "Temperature", min: 77, max: 113, maxDecimals: 3, maxIntegerDigits: 3, unit: "°F" }
    : { label: "Temperature", min: 25, max: 45, maxDecimals: 2, maxIntegerDigits: 2, unit: "°C" };
  const result = parseDecimal(raw, rule);
  if (result.error || result.value === null || temperatureUnit === "C") return result;

  const celsius = Number(((result.value - 32) * 5 / 9).toFixed(2));
  return { value: celsius, error: null };
}

export function validateNursingMeasurements(
  values: NursingIntakeDraft,
  rawValues: Partial<Record<NursingMeasurementKey, string>>,
  temperatureUnit: NursingTemperatureUnit,
): Partial<Record<NursingMeasurementKey, string>> {
  const keys: NursingMeasurementKey[] = [
    "bpSystolic", "bpDiastolic", "pulseRate", "temperatureC",
    "oxygenSaturation", "respiratoryRate", "weightKg", "heightCm",
  ];
  const parsed = new Map<NursingMeasurementKey, MeasurementResult>();
  const errors: Partial<Record<NursingMeasurementKey, string>> = {};
  for (const key of keys) {
    const raw = rawValues[key] ?? formatNursingMeasurement(key, values[key], key === "temperatureC" ? temperatureUnit : "C");
    const result = validateNursingMeasurement(key, raw, key === "temperatureC" ? temperatureUnit : "C");
    parsed.set(key, result);
    if (result.error) errors[key] = result.error;
  }

  const systolic = parsed.get("bpSystolic");
  const diastolic = parsed.get("bpDiastolic");
  if (systolic && diastolic && !systolic.error && !diastolic.error
    && systolic.value !== null && diastolic.value !== null && systolic.value <= diastolic.value) {
    errors.bpSystolic = "Systolic blood pressure must be greater than diastolic blood pressure.";
  }
  return errors;
}

export function formatNursingMeasurement(
  key: NursingMeasurementKey,
  value: number | null,
  temperatureUnit: NursingTemperatureUnit,
): string {
  if (value === null) return "";
  if (key !== "temperatureC") return String(value);
  if (temperatureUnit === "C") return String(value);
  const exact = value * 9 / 5 + 32;
  return String(Number(exact.toFixed(3)));
}
