import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  claimNursingEncounter, getNursingIntakeContext, getNursingIntakes, getNursingQueue,
  handoffNursingEncounter, NursingRequestError, releaseNursingClaim, saveNursingIntake,
  getSharedNursingVitals, handoffSharedNursingVitals, type SharedNursingVitals,
  type NursingHandoff, type NursingIntake, type NursingIntakeContext, type NursingIntakeDraft, type NursingQueueItem,
} from "../../api/nursing";
import ConfirmDialog from "../common/ConfirmDialog";
import { useClinicalDraftGuard, type ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";
import { draftFromIntake, emptyNursingDraft, matchesNewNursingRevision, sameNursingDraft } from "./nursingIntakeDraft";
import {
  formatNursingMeasurement, validateNursingMeasurement, validateNursingMeasurements,
  type NursingMeasurementKey, type NursingTemperatureUnit,
} from "./nursingVitalsValidation";
import { filterNursingQueue, type NursingPriorityFilter } from "./nursingQueueFilters";
import { formatClinicCheckIn, formatQueueElapsed } from "./queueTime";
import "./NursingWorkspace.css";

const vitals = [
  ["bpSystolic", "Systolic BP (mmHg)"],
  ["bpDiastolic", "Diastolic BP (mmHg)"],
  ["pulseRate", "Pulse (bpm)"],
  ["oxygenSaturation", "Oxygen saturation (%)"],
  ["respiratoryRate", "Respiratory rate (breaths/min)"],
  ["weightKg", "Weight (kg)"],
] as const;
const height = ["heightCm", "Height (cm)"] as const;
const intakeNotes = [
  ["allergies", "Allergies", 2],
  ["medicationReconciliation", "Current medications", 2],
  ["nursingNotes", "Nursing notes", 3],
] as const;

function IntakeTemperature({ rawValue, unit, error, onChange, onBlur, onUnitChange }: {
  rawValue: string;
  unit: NursingTemperatureUnit;
  error?: string;
  onChange: (raw: string) => void;
  onBlur: () => void;
  onUnitChange: (unit: NursingTemperatureUnit) => void;
}) {
  const errorId = "nursing-temperature-error";

  return (
    <div className={`nursing-temperature nursing-vital-field${error ? " has-error" : ""}`}>
      <div className="nursing-temperature-label">
        <label htmlFor="intake-temperature">Temperature</label>
        <select aria-label="Temperature unit" value={unit} onChange={(event) => onUnitChange(event.target.value === "C" ? "C" : "F")}>
          <option value="F">&deg;F</option>
          <option value="C">&deg;C</option>
        </select>
      </div>
      <input id="intake-temperature" name="temperatureC" type="text" inputMode="decimal"
        value={rawValue} aria-invalid={Boolean(error)}
        aria-describedby={error ? `intake-temperature-unit ${errorId}` : "intake-temperature-unit"}
        onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />
      <span id="intake-temperature-unit" className="nursing-temperature-unit">{unit === "F" ? "Degrees Fahrenheit" : "Degrees Celsius"}</span>
      {error && <span id={errorId} className="nursing-vital-error">{error}</span>}
    </div>
  );
}

type Operation = "open" | "refresh" | "claim" | "save" | "handoff" | "release" | "reconcile";
type Uncertain =
  | { kind: "save"; item: NursingQueueItem; previousRevision: number; draft: NursingIntakeDraft }
  | { kind: "claim" | "handoff" | "release"; item: NursingQueueItem };

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

function rejected(cause: unknown) {
  return cause instanceof NursingRequestError && [400, 401, 403, 404, 409, 422].includes(cause.status);
}

function lostAccess(cause: unknown) {
  return cause instanceof NursingRequestError && [401, 403, 404].includes(cause.status);
}

function ownsClaim(item: NursingQueueItem | undefined, staffId: number) {
  return item?.status === "CLAIMED" && item.claimedByStaffId === staffId;
}

function confirmedHandoff(receipt: NursingHandoff | null | undefined, item: NursingQueueItem) {
  return receipt && receipt.patientVisitId === item.patientVisitId && receipt.assignedDoctorId === item.assignedDoctorId
    && Number.isSafeInteger(receipt.doctorQueueEntryId) && receipt.doctorQueueEntryId > 0
    && receipt.status === "WAITING" && typeof receipt.handedOffAt === "string" && receipt.handedOffAt.length > 0;
}

async function readContext(visitId: number, signal?: AbortSignal) {
  const result = await getNursingIntakeContext(visitId, signal);
  if (!result || result.patientVisitId !== visitId || !Number.isSafeInteger(result.queueEntryId)
      || result.queueEntryId <= 0 || !["WAITING", "CLAIMED", "HANDED_OFF"].includes(result.status)) {
    throw new Error("The server could not verify this nursing encounter.");
  }
  return result;
}

async function readHistory(item: NursingQueueItem) {
  const records = await getNursingIntakes(item.queueEntryId);
  if (!Array.isArray(records) || records.some((record) => record.queueEntryId !== item.queueEntryId)) {
    throw new Error("The server could not verify this intake history.");
  }
  return records;
}

function isEarlierClinicCheckIn(value: unknown): boolean {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const dayKey = (d: Date) => {
    const parts = format.formatToParts(d);
    return ["year", "month", "day"].map(type => parts.find(p => p.type === type)?.value ?? "").join("");
  };
  return dayKey(date) < dayKey(new Date());
}

function NursingWorkspace({ staffId, leaveGuard, targetVisitId, onHandoffComplete, onOpenPatientFlow, startIntakeOnOpen, onReturnToOverview, checkInRevision = 0 }: {
  checkInRevision?: number;
  staffId: number;
  leaveGuard: ClinicalLeaveGuard;
  targetVisitId?: number;
  onHandoffComplete: (visitId: number) => void;
  startIntakeOnOpen?: boolean;
  onReturnToOverview?: () => void;
  onOpenPatientFlow?: () => void;
}) {
  const [dismissedVisit, setDismissedVisit] = useState<number | undefined>(undefined);
  const [queue, setQueue] = useState<NursingQueueItem[]>([]);
  const [queueState, setQueueState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [selected, setSelected] = useState<NursingQueueItem | null>(null);
  const [context, setContext] = useState<NursingIntakeContext | null>(null);
  const [history, setHistory] = useState<NursingIntake[] | null>(null);
  const [draft, setDraft] = useState(emptyNursingDraft);
  const [rawMeasurements, setRawMeasurements] = useState<Partial<Record<NursingMeasurementKey, string>>>({});
  const [touchedMeasurements, setTouchedMeasurements] = useState<Partial<Record<NursingMeasurementKey, boolean>>>({});
  const [temperatureUnit, setTemperatureUnit] = useState<NursingTemperatureUnit>("F");
  const [target, setTarget] = useState<NursingIntakeContext | "unavailable" | null>(null);
  const [dialog, setDialog] = useState<"handoff" | "shared" | "release" | null>(null);
  const [sharedLookup, setSharedLookup] = useState<{ queueId: number; revision: number; data?: SharedNursingVitals; error?: boolean } | null>(null);
  const [sharedRevision, setSharedRevision] = useState(0);
  const [uncertain, setUncertain] = useState<Uncertain | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [queueSearch, setQueueSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<NursingPriorityFilter>("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const mounted = useRef(false);
  const operation = useRef<Operation | null>(null);
  const lastCheckInRevision = useRef(checkInRevision);
  const encounterNavigationPending = useRef(false);
  const autoOpenedTarget = useRef<number | undefined>(undefined);
  const [settledAutoOpenTarget, setSettledAutoOpenTarget] = useState<number | undefined>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const intakeHeading = useRef<HTMLHeadingElement>(null);

  const current = queue.find((item) => item.queueEntryId === selected?.queueEntryId
    && item.patientVisitId === selected.patientVisitId);
  const latest = history?.at(-1);
  const measurementErrors = validateNursingMeasurements(draft, rawMeasurements, temperatureUnit);
  const hasInvalidMeasurementInput = Object.keys(rawMeasurements).some((key) =>
    Boolean(measurementErrors[key as NursingMeasurementKey]));
  const ownsActiveClaim = queueState === "ready" && ownsClaim(current, staffId);
  const canEdit = Boolean(ownsActiveClaim && context?.ownedByCurrentNurse && history
    && (!latest || latest.recordState === "DRAFT"));
  const hasUnsaved = Boolean(history && !sameNursingDraft(draft, latest ? draftFromIntake(latest) : emptyNursingDraft()));
  const sharedQueueId = canEdit && history?.length === 0 && selected && !selected.emergencyPriority
    ? selected.queueEntryId : null;
  const sharedResult = sharedLookup?.queueId === sharedQueueId && sharedLookup?.revision === sharedRevision ? sharedLookup : null;
  const shared = sharedResult?.data;
  const hasEditedMeasurements = Object.keys(rawMeasurements).length > 0
    || [...vitals, height].some(([key]) => draft[key] !== null)
    || draft.temperatureC !== null;
  const canShare = Boolean(shared && canEdit && !hasEditedMeasurements && !hasInvalidMeasurementInput
    && selected?.assignedDoctorId != null && history?.length === 0);
  const doctorOptions = [...new Map(queue.filter((item) => item.assignedDoctorId !== null)
    .map((item) => [String(item.assignedDoctorId), item.assignedDoctorName] as const))]
    .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  const visibleQueue = filterNursingQueue(onReturnToOverview ? queue.filter(row => row.patientVisitId === targetVisitId) : queue, staffId, {
    search: queueSearch, priority: priorityFilter, assignedDoctor: doctorFilter,
  });
  useClinicalDraftGuard(hasUnsaved || hasInvalidMeasurementInput || uncertain !== null, busy !== null || dialog !== null, leaveGuard);

  useEffect(() => {
    if (sharedQueueId === null) return;
    const controller = new AbortController();
    void getSharedNursingVitals(sharedQueueId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (data && (!Number.isSafeInteger(data.origin?.recordId) || data.origin.recordId <= 0
          || !Number.isSafeInteger(data.origin.visitId) || data.origin.visitId <= 0
          || !Number.isSafeInteger(data.origin.nurseStaffId) || data.origin.nurseStaffId <= 0
          || typeof data.origin.signedAt !== "string"
          || !["bpSystolic", "bpDiastolic", "pulseRate", "temperatureC", "respiratoryRate",
            "oxygenSaturation", "heightCm", "weightKg", "bmi"].every(key => {
              const value = data[key as keyof SharedNursingVitals];
              return value === null || typeof value === "number" && Number.isFinite(value);
            })
          || (data.allergies != null && typeof data.allergies !== "string")
          || (data.medicationReconciliation != null && typeof data.medicationReconciliation !== "string"))) {
        throw new Error("Shared nursing measurements could not be verified.");
      }
      setSharedLookup({ queueId: sharedQueueId, revision: sharedRevision, data });
    }).catch(() => {
      if (!controller.signal.aborted) setSharedLookup({ queueId: sharedQueueId, revision: sharedRevision, error: true });
    });
    return () => controller.abort();
  }, [sharedQueueId, sharedRevision]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const [queueResult, targetResult] = await Promise.allSettled([
        getNursingQueue(signal),
        targetVisitId === undefined ? null : readContext(targetVisitId, signal),
      ]);
      if (signal.aborted) return;
      const rows = queueResult.status === "fulfilled" && Array.isArray(queueResult.value) ? queueResult.value : null;
      setQueue(rows ?? []);
      setQueueState(rows ? "ready" : "unavailable");
      if (targetResult.status === "rejected") {
        setTarget("unavailable");
        return;
      }
      setTarget(targetResult.value);
    }

    void load();
    return () => { mounted.current = false; controller.abort(); };
  }, [staffId, targetVisitId]);

  // Refresh the queue after a reception check-in, but never reload an open
  // intake or overwrite its unsaved measurements. Defer until it is closed.
  useEffect(() => {
    if (lastCheckInRevision.current === checkInRevision || selected || busy || uncertain || dialog || targetVisitId !== undefined) return;
    const controller = new AbortController();
    void getNursingQueue(controller.signal).then((rows) => {
      if (controller.signal.aborted || operation.current) return;
      if (!Array.isArray(rows)) throw new Error("The server returned no nursing queue.");
      setQueue(rows);
      setQueueState("ready");
      lastCheckInRevision.current = checkInRevision;
    }).catch(() => {
      if (controller.signal.aborted || operation.current) return;
      setQueueState("unavailable");
      setError("Could not refresh the nursing queue after check-in. Select Refresh queue to try again.");
      lastCheckInRevision.current = checkInRevision;
    });
    return () => controller.abort();
  }, [checkInRevision, selected, busy, uncertain, dialog, targetVisitId]);

  function start(next: Operation) {
    if (operation.current) return false;
    operation.current = next;
    setBusy(next);
    setError("");
    setSuccess("");
    return true;
  }

  function finish() {
    operation.current = null;
    if (mounted.current) setBusy(null);
  }

  function setRevision(records: NursingIntake[]) {
    setHistory(records);
    const record = records.at(-1);
    setDraft(record ? draftFromIntake(record) : emptyNursingDraft());
    setRawMeasurements({});
    setTouchedMeasurements({});
    setTemperatureUnit("F");
  }

  function clearSelected() {
    setSharedLookup(null);
    setSelected(null);
    setContext(null);
    setHistory(null);
    setDraft(emptyNursingDraft());
    setRawMeasurements({});
    setTouchedMeasurements({});
    setTemperatureUnit("F");
  }

  async function refreshQueue() {
    try {
      const rows = await getNursingQueue();
      if (!Array.isArray(rows)) throw new Error("The server returned no nursing queue.");
      if (mounted.current) {
        setQueue(rows);
        setQueueState("ready");
        if (selected && !ownsClaim(rows.find((row) => row.queueEntryId === selected.queueEntryId
          && row.patientVisitId === selected.patientVisitId), staffId)) setContext(null);
      }
      return rows;
    } catch (cause) {
      if (mounted.current) {
        setQueue([]);
        setQueueState("unavailable");
      }
      throw cause;
    }
  }

  async function openClaimed(item: NursingQueueItem, checked?: NursingIntakeContext) {
    if (!mounted.current) return;
    setSharedLookup(null);
    setSharedRevision(value => value + 1);
    setSelected(item);
    setContext(null);
    setHistory(null);
    setDraft(emptyNursingDraft());
    setRawMeasurements({});
    setTouchedMeasurements({});
    setTemperatureUnit("F");
    const status = checked ?? await readContext(item.patientVisitId);
    if (status.queueEntryId !== item.queueEntryId || status.status !== "CLAIMED" || !status.ownedByCurrentNurse) {
      throw new Error("Your active claim could not be confirmed. Refresh the queue and try again.");
    }
    const records = await readHistory(item);
    if (!mounted.current) return;
    setContext(status);
    setRevision(records);
    if (targetVisitId === status.patientVisitId) setTarget(status);
    requestAnimationFrame(() => intakeHeading.current?.focus());
  }

  async function choose(item: NursingQueueItem) {
    if (uncertain || operation.current) return;
    const claiming = item.status === "WAITING";
    if (!start(claiming ? "claim" : "open")) return;
    let action: Uncertain | null = claiming ? { kind: "claim", item } : null;
    try {
      if (claiming) {
        const claimed = await claimNursingEncounter(item.queueEntryId);
        if (!claimed || claimed.queueEntryId !== item.queueEntryId || claimed.patientVisitId !== item.patientVisitId
          || !ownsClaim(claimed, staffId)) throw new Error("The claim response could not be verified.");
        if (!mounted.current) return;
        action = null;
        setQueue((rows) => rows.map((row) => row.queueEntryId === claimed.queueEntryId ? claimed : row));
        await openClaimed(claimed);
      } else {
        await openClaimed(item);
      }
    } catch (cause) {
      if (action && !rejected(cause)) await recover(action);
      else if (mounted.current) {
        if (lostAccess(cause)) clearSelected();
        setError(errorMessage(cause, "Could not open nursing intake."));
        await refreshQueue().catch(() => undefined);
      }
    } finally {
      finish();
    }
  }

  async function recover(action: Uncertain) {
    if (!mounted.current) return;
    setUncertain(action);
    try {
      const status = await readContext(action.item.patientVisitId);
      if (!mounted.current) return;
      if (status.queueEntryId !== action.item.queueEntryId) throw new Error("The server returned a different queue entry.");
      if (targetVisitId === status.patientVisitId) setTarget(status);
      if (status.status !== "CLAIMED" || !status.ownedByCurrentNurse) setContext(null);

      if (action.kind === "save" && status.status === "CLAIMED" && status.ownedByCurrentNurse) {
        const records = await readHistory(action.item);
        if (!mounted.current) return;
        if (matchesNewNursingRevision(records.at(-1), {
          queueEntryId: action.item.queueEntryId, nurseStaffId: staffId,
          previousRevision: action.previousRevision, draft: action.draft,
        })) {
          setRevision(records);
          setContext(status);
          setUncertain(null);
          setSuccess("Saved intake confirmed. Review it before sending to the Doctor.");
          return;
        }
      } else if (action.kind === "handoff" && status.status === "HANDED_OFF" && confirmedHandoff(status.handoff, action.item)) {
        await completeHandoff(action.item);
        return;
      } else if (action.kind === "claim" && status.status === "CLAIMED" && status.ownedByCurrentNurse) {
        const rows = await refreshQueue();
        const claimed = rows.find((row) => row.queueEntryId === action.item.queueEntryId
          && row.patientVisitId === action.item.patientVisitId && ownsClaim(row, staffId));
        if (claimed && mounted.current) {
          setUncertain(null);
          await openClaimed(claimed, status);
          setSuccess("Claim confirmed.");
          return;
        }
      } else if (action.kind === "release" && status.status === "WAITING") {
        await completeRelease();
        return;
      }
    } catch (cause) {
      // A later read can confirm an outcome. A failed status check cannot justify repeating the write.
      if (mounted.current) {
        setContext(null);
        if (lostAccess(cause)) {
          clearSelected();
          if (targetVisitId === action.item.patientVisitId) setTarget("unavailable");
        }
      }
    }
    if (mounted.current) setError("The server has not confirmed the outcome. Check server status before taking another action.");
  }

  async function refresh() {
    setSharedRevision(value => value + 1);
    if (!start(uncertain ? "reconcile" : "refresh")) return;
    try {
      if (uncertain) {
        await recover(uncertain);
        return;
      }
      const rows = await refreshQueue();
      if (!mounted.current) return;
      if (selected && ownsClaim(rows.find((row) => row.queueEntryId === selected.queueEntryId
        && row.patientVisitId === selected.patientVisitId), staffId)) {
        try {
          const currentContext = await readContext(selected.patientVisitId);
          if (!mounted.current) return;
          if (currentContext.queueEntryId === selected.queueEntryId && currentContext.status === "CLAIMED"
            && currentContext.ownedByCurrentNurse) setContext(currentContext);
          else setContext(null);
        } catch (cause) {
          if (!mounted.current) return;
          setContext(null);
          if (lostAccess(cause)) clearSelected();
        }
      }
      if (targetVisitId !== undefined) {
        try {
          const status = await readContext(targetVisitId);
          if (!mounted.current) return;
          setTarget(status);
          if (selected?.patientVisitId === targetVisitId
            && (status.status !== "CLAIMED" || !status.ownedByCurrentNurse)) {
            setContext(null);
          }
        } catch {
          if (mounted.current) {
            setTarget("unavailable");
            if (selected?.patientVisitId === targetVisitId) setContext(null);
          }
        }
      }
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause, "Could not refresh the nursing queue."));
    } finally {
      finish();
    }
  }

  function validateIntake() {
    const errors = validateNursingMeasurements(draft, rawMeasurements, temperatureUnit);
    const keys: NursingMeasurementKey[] = [
      "bpSystolic", "bpDiastolic", "pulseRate", "temperatureC",
      "oxygenSaturation", "respiratoryRate", "weightKg", "heightCm",
    ];
    setTouchedMeasurements(Object.fromEntries(keys.map((key) => [key, true])));
    const firstInvalid = keys.find((key) => errors[key]);
    if (firstInvalid) {
      const input = form.current?.querySelector<HTMLElement>(`[name=${firstInvalid}]`);
      const details = input?.closest("details");
      if (details) details.open = true;
      requestAnimationFrame(() => {
        input?.scrollIntoView({ block: "center", behavior: "smooth" });
        input?.focus();
      });
      return false;
    }
    return true;
  }

  function measurementRawValue(key: NursingMeasurementKey) {
    return rawMeasurements[key] ?? formatNursingMeasurement(
      key, draft[key], key === "temperatureC" ? temperatureUnit : "C",
    );
  }

  function changeMeasurement(key: NursingMeasurementKey, raw: string) {
    setRawMeasurements((currentValues) => ({ ...currentValues, [key]: raw }));
    const result = validateNursingMeasurement(key, raw, key === "temperatureC" ? temperatureUnit : "C");
    if (!result.error) {
      setDraft((currentDraft) => ({ ...currentDraft, [key]: result.value }));
    }
  }

  function touchMeasurement(key: NursingMeasurementKey) {
    setTouchedMeasurements((currentValues) => ({ ...currentValues, [key]: true }));
  }

  function visibleMeasurementError(key: NursingMeasurementKey) {
    const relatedBloodPressureTouched = key === "bpSystolic" || key === "bpDiastolic"
      ? Boolean(touchedMeasurements.bpSystolic || touchedMeasurements.bpDiastolic)
      : false;
    return touchedMeasurements[key] || relatedBloodPressureTouched ? measurementErrors[key] : undefined;
  }

  function changeTemperatureUnit(unit: NursingTemperatureUnit) {
    const result = validateNursingMeasurement("temperatureC", measurementRawValue("temperatureC"), temperatureUnit);
    if (result.error) {
      touchMeasurement("temperatureC");
      return;
    }
    setDraft((currentDraft) => ({ ...currentDraft, temperatureC: result.value }));
    setRawMeasurements((currentValues) => ({
      ...currentValues,
      temperatureC: formatNursingMeasurement("temperatureC", result.value, unit),
    }));
    setTemperatureUnit(unit);
  }

  async function commit(send: boolean) {
    if (!selected || !canEdit || uncertain || !history || !validateIntake() || !start(send ? "handoff" : "save")) return;
    const item = selected;
    let action: Uncertain | null = null;
    let saved = false;
    try {
      let record = latest;
      if (!send || !record || hasUnsaved) {
        const pendingSave = { kind: "save" as const, item, previousRevision: latest?.revision ?? 0, draft };
        action = pendingSave;
        record = await saveNursingIntake(item.queueEntryId, draft);
        if (!record || record.queueEntryId !== item.queueEntryId || record.nurseStaffId !== staffId
          || !Number.isSafeInteger(record.recordId) || record.recordId <= 0
          || !Number.isSafeInteger(record.revision) || record.revision <= pendingSave.previousRevision
          || record.recordState !== "DRAFT") throw new Error("The saved intake response could not be verified.");
        if (!mounted.current) return;
        action = null;
        saved = true;
        setRevision([...history, record]);
        setSuccess(`Intake revision ${record.revision} saved.`);
      }
      if (!send) return;
      const verified = (await readHistory(item)).at(-1);
      if (!mounted.current) return;
      if (!verified || verified.recordId !== record.recordId || verified.revision !== record.revision) {
        setContext(null);
        throw new Error("The saved revision changed before handoff. Reopen intake to review it.");
      }
      action = { kind: "handoff", item };
      const receipt = await handoffNursingEncounter(item.queueEntryId);
      if (!confirmedHandoff(receipt, item)) throw new Error("The Doctor handoff response could not be verified.");
      if (mounted.current) await completeHandoff(item);
    } catch (cause) {
      if (!mounted.current) return;
      if (action && !rejected(cause)) {
        setDialog(null);
        await recover(action);
      } else {
        if (lostAccess(cause)) {
          clearSelected();
          setDialog(null);
          if (targetVisitId === item.patientVisitId) setTarget("unavailable");
        }
        setError(`${saved ? "Intake was saved. " : ""}${errorMessage(cause, send ? "Could not send this encounter to the Doctor." : "Could not save intake.")}`);
        if (action && rejected(cause)) await refreshQueue().catch(() => undefined);
      }
    } finally {
      finish();
    }
  }

  async function commitShared() {
    if (!selected || !shared || !canShare || uncertain || !start("handoff")) return;
    const item = selected;
    const action = { kind: "handoff" as const, item };
    try {
      const receipt = await handoffSharedNursingVitals(item.queueEntryId, {
        sourceRecordId: shared.origin.recordId, confirmed: true,
        allergies: draft.allergies, medicationReconciliation: draft.medicationReconciliation,
        nursingNotes: draft.nursingNotes,
      });
      if (!confirmedHandoff(receipt, item)) throw new Error("The Doctor handoff response could not be verified.");
      if (mounted.current) await completeHandoff(item);
    } catch (cause) {
      if (!mounted.current) return;
      if (!rejected(cause)) {
        setDialog(null);
        await recover(action);
      } else {
        setDialog(null);
        if (lostAccess(cause)) {
          clearSelected();
          if (targetVisitId === item.patientVisitId) setTarget("unavailable");
        }
        setSharedRevision(value => value + 1);
        setError(errorMessage(cause, "Could not reuse these vitals. Review status or record fresh vitals."));
        await refreshQueue().catch(() => undefined);
      }
    } finally { finish(); }
  }

  async function completeHandoff(item: NursingQueueItem) {
    setDialog(null);
    setUncertain(null);
    clearSelected();
    if (targetVisitId === item.patientVisitId) {
      setTarget({
        patientVisitId: item.patientVisitId, queueEntryId: item.queueEntryId,
        status: "HANDED_OFF", ownedByCurrentNurse: false, patientReportedComplaints: null, handoff: null,
      });
    }
    setQueue((rows) => rows.filter((row) => row.queueEntryId !== item.queueEntryId));
    setSuccess(`Visit #${item.patientVisitId} sent to ${item.assignedDoctorName}'s queue.`);
    await refreshQueue().catch(() => {
      if (mounted.current) setError("Handoff confirmed. Refresh the queue to see its current state.");
    });
    if (mounted.current) onHandoffComplete(item.patientVisitId);
  }

  async function completeRelease() {
    setDialog(null);
    setUncertain(null);
    clearSelected();
    setSuccess("Claim released. Saved nursing intake revisions have been preserved.");
    await refreshQueue().catch(() => {
      if (mounted.current) setError("Claim release confirmed. Refresh the queue to see its current state.");
    });
    if (targetVisitId !== undefined && mounted.current) {
      try {
        const status = await readContext(targetVisitId);
        if (mounted.current) setTarget(status);
      } catch {
        if (mounted.current) setTarget("unavailable");
      }
    }
  }

  async function release() {
    if (!selected || !canEdit || hasUnsaved || uncertain || !start("release")) return;
    try {
      const released = await releaseNursingClaim(selected.queueEntryId);
      if (!released || released.queueEntryId !== selected.queueEntryId || released.patientVisitId !== selected.patientVisitId
        || released.status !== "WAITING") throw new Error("The release response could not be verified.");
      if (mounted.current) await completeRelease();
    } catch (cause) {
      if (!mounted.current) return;
      if (!rejected(cause)) {
        setDialog(null);
        await recover({ kind: "release", item: selected });
      } else {
        if (lostAccess(cause)) {
          clearSelected();
          setDialog(null);
          if (targetVisitId === selected.patientVisitId) setTarget("unavailable");
        }
        setError(errorMessage(cause, "Could not release the claim."));
        await refreshQueue().catch(() => undefined);
      }
    } finally {
      finish();
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canEdit && !busy && !uncertain) void commit(false);
  }

  async function backToEncounters() {
    if (blocked || encounterNavigationPending.current) return;
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      if (busy !== null || uncertain !== null) return;
      clearSelected();
      setSuccess("");
      setError("");
      if (onReturnToOverview && selected?.patientVisitId === targetVisitId) onReturnToOverview();
    } finally {
      encounterNavigationPending.current = false;
    }
  }

  async function chooseAfterLeaveCheck(item: NursingQueueItem) {
    if (blocked || encounterNavigationPending.current) return;
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      if (busy !== null || uncertain !== null || dialog !== null) return;
      if (item.patientVisitId === targetVisitId) autoOpenedTarget.current = targetVisitId;
      await choose(item);
    } finally {
      encounterNavigationPending.current = false;
      if (mounted.current && item.patientVisitId === targetVisitId && autoOpenedTarget.current === targetVisitId) {
        setSettledAutoOpenTarget(targetVisitId);
      }
    }
  }

  function patientInitials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  }

  const targetContext = target && target !== "unavailable" && target.patientVisitId === targetVisitId ? target : null;
  const targetItem = targetContext
    ? queue.find((row) => row.patientVisitId === targetContext.patientVisitId && row.queueEntryId === targetContext.queueEntryId)
    : undefined;
  const bmi = draft.heightCm !== null && draft.weightKg !== null
    && !measurementErrors.heightCm && !measurementErrors.weightKg
    ? (draft.weightKg / ((draft.heightCm / 100) ** 2)).toFixed(1)
    : "—";
  const blocked = busy !== null || uncertain !== null || dialog !== null;
  const targetAction = queueState === "ready" && targetItem
    ? targetContext?.status === "WAITING" && targetContext.ownedByCurrentNurse === false
      && targetItem.status === "WAITING" && targetItem.claimedByStaffId === null
      ? "Start intake"
      : targetContext?.status === "CLAIMED" && targetContext.ownedByCurrentNurse === true && ownsClaim(targetItem, staffId)
        ? "Continue intake" : null
    : null;
  useEffect(() => {
    if (targetVisitId === undefined || autoOpenedTarget.current === targetVisitId || selected || blocked
      || (targetAction !== "Continue intake" && !(startIntakeOnOpen && targetAction === "Start intake")) || !targetItem) return;
    autoOpenedTarget.current = targetVisitId;
    void chooseAfterLeaveCheck(targetItem).finally(() => {
      if (mounted.current) setSettledAutoOpenTarget(targetVisitId);
    });
    // Resume a verified existing claim, or start only after an explicit Overview intake action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetVisitId, targetAction, targetItem, selected, blocked, startIntakeOnOpen]);
  const targetMessage = target === "unavailable" ? "This visit is unavailable in Nursing. Refresh or review the active queue."
    : !targetContext ? "Checking encounter status…"
      : targetContext.status === "HANDED_OFF" ? "This encounter has already been sent to the Doctor."
        : targetContext.status === "CLAIMED" && !targetContext.ownedByCurrentNurse ? "This encounter is claimed by another nurse."
          : queueState === "unavailable" ? "The nursing queue is unavailable. Refresh before starting intake."
            : !targetItem ? "Refresh the queue to confirm this encounter is still available."
              : targetAction === "Start intake" ? "Start intake for this confirmed check-in."
                : targetAction === "Continue intake" ? "Your claim is active. Continue intake when ready."
                  : "The encounter status could not be confirmed. Refresh the queue before proceeding.";

  const hasAdditionalNotes = intakeNotes.some(([key]) => draft[key].trim());
  const encounterDetails = selected && (
    <aside className={`nursing-complaint${!context?.patientReportedComplaints?.trim() ? " is-empty" : ""}`} aria-labelledby="nursing-complaint-title">
      <h4 id="nursing-complaint-title">Patient-reported complaints</h4>
      <p className="nursing-complaint-text">{context?.patientReportedComplaints?.trim() ? context.patientReportedComplaints : "Not recorded"}</p>
      <dl className="nursing-encounter-status">
        {!(ownsActiveClaim && context?.status === "CLAIMED") && <div><dt>Status</dt><dd>{context?.status === "HANDED_OFF" ? "Handed off"
          : context?.status === "CLAIMED" ? "Claimed" : context?.status === "WAITING" ? "Waiting" : "Unconfirmed"}</dd></div>}
        <div><dt>Priority</dt><dd>{(current ?? selected).emergencyPriority ? "Emergency" : "Routine"}</dd></div>
      </dl>
      {(current ?? selected).emergencyNote?.trim() && <p className="nursing-emergency-alert"><strong>Emergency note</strong> {(current ?? selected).emergencyNote}</p>}
    </aside>
  );

  function vitalInput([key, label]: (typeof vitals)[number] | typeof height) {
    const unit = label.match(/\(([^)]+)\)$/)?.[1];
    const caption = label.replace(/\s*\([^)]+\)$/, "");
    const isBloodPressure = key === "bpSystolic" || key === "bpDiastolic";
    const error = visibleMeasurementError(key);
    const inputId = `nursing-${key}`;
    const errorId = `${inputId}-error`;
    return <div key={key} className={`nursing-vital-field${error ? " has-error" : ""}`}>
      <label htmlFor={inputId}>{caption}{unit && <span className="nursing-sr-only"> ({unit})</span>}</label>
      <div className="nursing-measurement-control"><input id={inputId} name={key} type="text" inputMode="decimal" value={measurementRawValue(key)}
        aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
        onChange={(event) => changeMeasurement(key, event.target.value)}
        onBlur={() => touchMeasurement(key)} />{unit && !isBloodPressure && <span aria-hidden="true" className="nursing-measurement-unit">{unit}</span>}</div>
      {error && <span id={errorId} className="nursing-vital-error">{error}</span>}
    </div>;
  }

  function queueAction(item: NursingQueueItem) {
    if (item.status === "WAITING") {
      return <button type="button" disabled={blocked}
        onClick={() => { void chooseAfterLeaveCheck(item); }}>Start intake</button>;
    }
    if (ownsClaim(item, staffId)) {
      const intakeOpen = selected?.queueEntryId === item.queueEntryId && canEdit;
      return <button type="button" disabled={blocked || intakeOpen}
        onClick={() => { void chooseAfterLeaveCheck(item); }}>{intakeOpen ? "Intake open" : "Continue intake"}</button>;
    }
    return <span className="nursing-handoff-label">{item.status === "HANDED_OFF" ? "Handed off" : "Claimed by another nurse"}</span>;
  }
  // Direct Overview navigation is not a request to render the shared queue.
  // Keep the same loading surface until the encounter and its history are verified.
  const directIntake = targetVisitId !== undefined && Boolean(onReturnToOverview);
  const openingDirect = directIntake && !uncertain && !error && (
    queueState === "loading" || busy === "open" || busy === "claim" ||
    (!selected && settledAutoOpenTarget !== targetVisitId &&
      (targetAction === "Continue intake" || (startIntakeOnOpen && targetAction === "Start intake")))
  );
  if (directIntake && (!selected || openingDirect)) {
    return (
      <section className="nursing-workspace" aria-labelledby="nursing-direct-title">
        <div className="nursing-intro">
          <div><h2 id="nursing-direct-title">Patient intake</h2></div>
          <div className="nursing-signature-actions">
            <button type="button" disabled={blocked} onClick={() => void backToEncountersForTarget()}>Back to Overview</button>
          </div>
        </div>
        <section className="nursing-target" aria-busy={openingDirect}>
          <div className="nursing-target-context">
            <strong>{selected?.patientName || targetItem?.patientName || `Visit #${targetVisitId}`}</strong>
            <p role="status">{openingDirect ? "Opening patient intake… Retrieving saved clinical information." : targetMessage}</p>
          </div>
          {!openingDirect && <div className="nursing-signature-actions">
            {targetAction && targetItem && !uncertain && <button type="button" disabled={blocked}
              onClick={() => void chooseAfterLeaveCheck(targetItem)}>{targetAction}</button>}
            <button type="button" disabled={busy !== null || dialog !== null} onClick={() => void refresh()}>{uncertain ? "Check server status" : "Refresh status"}</button>
          </div>}
        </section>
        {error && <p className="staff-inline-error" role="alert">{error}</p>}
        {success && <p className="nursing-success" role="status">{success}</p>}
      </section>
    );
  }

  async function backToEncountersForTarget() {
    if (blocked || encounterNavigationPending.current) return;
    encounterNavigationPending.current = true;
    try {
      if (leaveGuard.current && !await leaveGuard.current()) return;
      onReturnToOverview?.();
    } finally {
      encounterNavigationPending.current = false;
    }
  }
  return (
    <section className="nursing-workspace" aria-labelledby={selected ? undefined : "nursing-title"}>
      {!selected && <div className="nursing-intro">
        <div><h2 id="nursing-title">OPD queue</h2><p>Nursing intake and handoff to the assigned doctor.</p></div>
        <div className="nursing-signature-actions">
          {onReturnToOverview ? <button type="button" disabled={blocked} onClick={async () => {
            if (encounterNavigationPending.current) return;
            encounterNavigationPending.current = true;
            try { if (!leaveGuard.current || await leaveGuard.current()) onReturnToOverview(); }
            finally { encounterNavigationPending.current = false; }
          }}>Back to Overview</button> : onOpenPatientFlow && <button type="button" disabled={blocked} onClick={onOpenPatientFlow}>Clinic patient flow</button>}
          <button type="button" onClick={() => void refresh()} disabled={busy !== null}>{uncertain ? "Check server status" : "Refresh queue"}</button>
        </div>
      </div>}
      {targetVisitId !== undefined && !selected && !(targetContext?.status === "HANDED_OFF" && dismissedVisit === targetVisitId) && <section className={`nursing-target${targetContext?.status === "HANDED_OFF" ? " is-complete" : ""}`} aria-label="Check-in visit">
        <div className="nursing-target-context"><strong>{targetItem?.patientName || `Check-in visit #${targetVisitId}`}</strong>
          {targetItem && <span>Patient #{targetItem.patientId} · Visit #{targetItem.patientVisitId} · {targetItem.assignedDoctorName || "Unassigned doctor"}</span>}
          {targetItem?.emergencyPriority && <span className="nursing-priority"><i aria-hidden="true" />Emergency priority</span>}
          <p role="status">{targetMessage}</p>
        </div>
        {targetAction && targetItem && <button type="button" className="nursing-target-action" disabled={blocked}
          onClick={() => { void chooseAfterLeaveCheck(targetItem); }}>{targetAction}</button>}
        {targetContext?.status === "HANDED_OFF" && <button type="button" className="nursing-notice-dismiss" aria-label="Dismiss completed handoff notice" onClick={() => setDismissedVisit(targetVisitId)}>×</button>}
      </section>}
      {selected && (uncertain || !canEdit) && <div className="nursing-recovery-actions"><button type="button" onClick={() => void refresh()} disabled={busy !== null || dialog !== null}>{uncertain ? "Check server status" : "Refresh intake status"}</button>{!uncertain && <button type="button" disabled={blocked} onClick={backToEncounters}>{onReturnToOverview && selected?.patientVisitId === targetVisitId ? "Back to Overview" : "Back to queue"}</button>}</div>}
      {error && <p className="staff-inline-error" role="alert">{error}</p>}
      {success && <div className="nursing-success nursing-dismissible"><span role="status">{success}</span><button type="button" className="nursing-notice-dismiss" aria-label="Dismiss success notification" onClick={() => setSuccess("")}>×</button></div>}
      {!selected && !directIntake && <section className="nursing-premium-metrics" aria-label="Nursing queue summary">
        {[
          ["☷", "Active encounters", queue.length, "Authorized nursing queue"],
          ["◷", "Waiting for intake", queue.filter(item => item.status === "WAITING").length, "Not yet claimed"],
          ["↗", "My active intakes", queue.filter(item => ownsClaim(item, staffId)).length, "Continue saved intake"],
          ["!", "Emergency priority", queue.filter(item => item.emergencyPriority).length, "Across active encounters"],
        ].map(([symbol, label, count, note], index) => <article key={label} className={`nursing-premium-metric metric-${index}`}>
          <span aria-hidden="true" className="nursing-metric-symbol">{symbol}</span><div><span>{label}</span><strong>{queueState === "ready" ? count : "—"}</strong><small>{note}</small></div>
        </article>)}
      </section>}
      <div className="nursing-layout" data-intake-open={selected !== null}>
        {!directIntake && <section className="nursing-queue-panel" aria-label="Shared nursing queue">
          <header><div><h3>Nursing queue</h3><p className="nursing-panel-caption">Record measurements and send patients to the doctor.</p></div><span>{queueState === "ready" ? `${queue.length} active` : queueState === "loading" ? "Loading" : "Unavailable"}</span></header>
          {queueState === "loading" ? <p className="nursing-state">Loading shared queue…</p>
            : queueState === "unavailable" ? <p className="nursing-state">The queue could not be loaded. Select Refresh queue to try again.</p>
              : queue.length === 0 ? <p className="nursing-state">No encounters are waiting for nursing.</p>
                : <>
                  <div className="nursing-queue-tools">
                    <label className="nursing-queue-search">Search encounters
                      <input type="search" value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)}
                        placeholder="Patient name, patient ID or visit ID" />
                    </label>
                    <div className="nursing-queue-filters" role="group" aria-label="Encounter filters">
                      {([ ["all", "All patients"], ["emergency", "Emergency"], ["routine", "Routine"], ["mine", "My encounters"] ] as const)
                        .map(([value, label]) => <button type="button" key={value} aria-pressed={priorityFilter === value}
                          onClick={() => setPriorityFilter(value)}>{label}<span className="premium-filter-count">{value === "all" ? queue.length : value === "emergency" ? queue.filter(item => item.emergencyPriority).length : value === "routine" ? queue.filter(item => !item.emergencyPriority).length : queue.filter(item => ownsClaim(item, staffId)).length}</span></button>)}
                    </div>
                    <label className="nursing-doctor-filter">Assigned doctor
                      <select value={doctorFilter} onChange={(event) => setDoctorFilter(event.target.value)}>
                        <option value="all">All doctors</option>
                        <option value="unassigned">Unassigned</option>
                        {doctorOptions.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className={`nursing-queue-scope${visibleQueue.length === queue.length ? " nursing-sr-only" : ""}`} role="status">
                    {visibleQueue.length !== queue.length ? `${visibleQueue.length} of ${queue.length} active visits` : `${queue.length} active visits`}
                  </p>
                  {visibleQueue.length === 0 ? <p className="nursing-state">No active encounters match these search and filter settings.</p>
                    : <table className="nursing-queue-table">
                      <thead><tr><th scope="col">Patient / visit</th><th scope="col">Assigned doctor</th>
                        <th scope="col">Check-in / elapsed</th><th scope="col">Intake status</th><th scope="col">Action</th></tr></thead>
                      <tbody>{visibleQueue.map((item) => <tr key={item.queueEntryId}
                        className={[item.patientVisitId === targetVisitId ? "is-target" : "", item.emergencyPriority ? "is-emergency" : ""].filter(Boolean).join(" ")}>
                        <th scope="row" data-label="Patient"><span className="nursing-patient-cell">
                          <span className="nursing-patient-initials" aria-hidden="true">{patientInitials(item.patientName)}</span>
                          <span><strong>{item.patientName}</strong><small>Patient #{item.patientId} · Visit #{item.patientVisitId}</small>{item.emergencyPriority ? <span className="nursing-priority"><i aria-hidden="true" />Emergency</span> : <small className="nursing-routine">Routine</small>}</span>
                        </span></th>
                        <td data-label="Assigned doctor">{item.assignedDoctorName || "Unassigned"}</td>
                        <td data-label="Check-in / elapsed"><span className="nursing-time-cell"><strong>{formatQueueElapsed(item.waitingSeconds)}</strong><small>Check-in: {formatClinicCheckIn(item.checkedInAt)}</small>{isEarlierClinicCheckIn(item.checkedInAt) && <small className="nursing-prior-day">Previous-day check-in</small>}</span></td>
                        <td data-label="Intake status"><span className={`nursing-intake-status is-${item.status.toLowerCase()}`}>
                          {item.status === "WAITING" ? "Waiting for intake" : ownsClaim(item, staffId) ? "In progress · You" : item.status === "HANDED_OFF" ? "Handed off" : "Claimed by another nurse"}
                        </span></td>
                        <td data-label="Action">{queueAction(item)}</td>
                      </tr>)}</tbody>
                    </table>}
                  <footer className="premium-nursing-footer"><span>Showing {visibleQueue.length} of {queue.length} active encounters</span><span>Check-in times in IST</span></footer>
                </>}
        </section>}

        <section className="nursing-intake-panel" aria-label="Nursing intake form">
          {!selected ? <p className="nursing-state">Claim or open an encounter to record intake.</p> : <>
            <header className="nursing-patient-context">
              <div className="nursing-patient-identity">
                <span className="nursing-patient-initials" aria-hidden="true">{patientInitials(selected.patientName)}</span>
                <div>
                  <span className="intake-eyebrow">CLINICAL INTAKE</span><h3 ref={intakeHeading} tabIndex={-1}>{selected.patientName}</h3>
                  <p>Patient #{selected.patientId} &middot; Visit #{selected.patientVisitId}{selected.patientAge != null && ` · ${selected.patientAge} years`}{selected.patientGender && ` · ${selected.patientGender}`}</p>
                </div>
              </div>
              <dl className="nursing-assigned-doctor">
                <dt>Assigned doctor</dt><dd>{(current ?? selected).assignedDoctorName || "Unassigned"}</dd>
              </dl>
              <div className="nursing-context-status">
                <span className="nursing-claim-status">{ownsActiveClaim ? "Claimed by you" : "Active claim unconfirmed"}</span>
                {(current ?? selected).emergencyPriority && <span className="nursing-priority">Emergency priority</span>}
              </div>
            </header>
            {history === null || (!canEdit && !hasUnsaved && !uncertain) ? <div className="nursing-clinical-grid">
              <p className="nursing-state" role="status">{history === null
                ? busy ? "Loading intake…" : directIntake ? "Return to Overview and reopen this intake to try again." : "Open the intake from the queue to try again."
                : "An active claim is required to view or edit intake."}</p>
              {encounterDetails}
            </div> : (
                <form ref={form} onSubmit={save} onInvalid={(event) => {
                  const details = (event.target as HTMLElement).closest("details");
                  if (details) details.open = true;
                }}>
                  <div className="nursing-clinical-scroll">
                    {!canEdit && <p className="workspace-draft-state" role="status">Editing is unavailable until the active claim is verified.</p>}
                    {draft.allergies.trim() && <p className="nursing-allergy-alert"><strong>Allergies</strong> {draft.allergies}</p>}
                    {sharedQueueId !== null && (shared || sharedResult?.error) && <section className="nursing-shared-vitals" aria-label="Shared nursing vital signs">
                      {shared ? <>
                        <div className="nursing-shared-heading">
                          <div><h4>Existing nursing measurements</h4><p>Same clinic attendance · Original visit #{shared.origin.visitId}</p>
                            <p>Original intake signed {formatClinicCheckIn(shared.origin.signedAt)} · Staff #{shared.origin.nurseStaffId}</p></div>
                          <button type="button" disabled={blocked} onClick={() => setSharedRevision(value => value + 1)}>Refresh vitals</button>
                        </div>
                        <dl className="nursing-shared-grid">
                          {[
                            ["Blood pressure", shared.bpSystolic == null && shared.bpDiastolic == null ? null : `${shared.bpSystolic ?? "—"}/${shared.bpDiastolic ?? "—"} mmHg`],
                            ["Pulse", shared.pulseRate == null ? null : `${shared.pulseRate} bpm`],
                            ["Temperature", shared.temperatureC == null ? null : `${(shared.temperatureC * 1.8 + 32).toFixed(1)} °F`],
                            ["SpO₂", shared.oxygenSaturation == null ? null : `${shared.oxygenSaturation}%`],
                            ["Respiratory rate", shared.respiratoryRate == null ? null : `${shared.respiratoryRate} breaths/min`],
                            ["Height", shared.heightCm == null ? null : `${shared.heightCm} cm`],
                            ["Weight", shared.weightKg == null ? null : `${shared.weightKg} kg`],
                            ["BMI", shared.bmi == null ? null : `${shared.bmi} kg/m²`],
                          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "Not recorded"}</dd></div>)}
                        </dl>
                        {(shared.allergies || shared.medicationReconciliation) && <div className="nursing-shared-notes">
                          <p><strong>Previously documented allergies:</strong> {shared.allergies || "Not recorded"}</p>
                          <p><strong>Previously documented medications:</strong> {shared.medicationReconciliation || "Not recorded"}</p>
                          <p>Review these statements. Existing text will be retained unless you enter updated information under Additional clinical notes.</p>
                        </div>}
                        <p>Reuse only after reviewing the patient's current condition and measurement time. Enter fresh measurements below if needed; prior nursing notes will not be copied.</p>
                        <div className="nursing-shared-actions">
                          <button type="button" disabled={blocked} onClick={() => {
                            form.current?.querySelector<HTMLInputElement>("[name=bpSystolic]")?.focus();
                          }}>Record fresh vitals</button>
                          <button type="button" className="nursing-shared-primary" disabled={blocked || !canShare}
                            onClick={() => { setError(""); setDialog("shared"); }}>Use existing vitals &amp; send to Doctor</button>
                        </div>
                        {hasEditedMeasurements && <p role="status">You have started recording fresh measurements. Continue with the regular intake workflow.</p>}
                      </> : <><p role="status">Shared measurements could not be checked. You can still record fresh vitals.</p>
                        <button type="button" disabled={blocked} onClick={() => setSharedRevision(value => value + 1)}>Retry shared vitals</button></>}
                    </section>}
                    <div className="nursing-clinical-grid">
                      {encounterDetails}
                      <fieldset className="nursing-intake-fields" aria-label="Clinical measurements and notes" disabled={blocked || !canEdit}>
                        <div className="nursing-vitals">
                          <div className="intake-section-heading"><span className="intake-section-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 12h5l3-7 4 14 3-7h5" /></svg></span><div><h4>Vital signs</h4><p className="nursing-vitals-caption">Record measured values only.</p></div></div>
                          {sharedQueueId !== null && !shared && !sharedResult?.error && !hasEditedMeasurements
                            && <button type="button" className="nursing-check-shared" disabled={!sharedResult}
                              onClick={() => setSharedRevision(value => value + 1)}>
                              {sharedResult ? "Check for shared vitals" : "Checking shared vitals…"}
                            </button>}
                          <div className="nursing-vitals-grid">
                            <div className="nursing-bp-group" role="group" aria-label="Blood pressure">
                              <h5>Blood pressure <span>mmHg</span></h5><div className="nursing-bp-pair">{vitals.slice(0, 2).map(vitalInput)}</div>
                            </div>
                            {vitalInput(vitals[2])}
                            <IntakeTemperature key={selected.queueEntryId} rawValue={measurementRawValue("temperatureC")}
                              unit={temperatureUnit} error={visibleMeasurementError("temperatureC")}
                              onChange={(raw) => changeMeasurement("temperatureC", raw)}
                              onBlur={() => touchMeasurement("temperatureC")} onUnitChange={changeTemperatureUnit} />
                            {vitals.slice(3, 5).map(vitalInput)}
                          </div>
                          <div className="nursing-body-measurements" role="group" aria-label="Height, weight and calculated BMI">
                            <h4 className="intake-body-heading">Body measurements</h4>
                            <div className="nursing-vitals-grid">
                              {vitalInput(height)}
                              {vitalInput(vitals[5])}
                              <p className="nursing-bmi">Calculated BMI <strong>{bmi}</strong></p>
                            </div>
                          </div>
                        </div>
                        <details open className="nursing-additional-notes" key={selected.queueEntryId}>
                          <summary>Clinical notes{hasAdditionalNotes && <span>Information recorded</span>}</summary>
                          <div className="nursing-notes-content"><p className="intake-notes-hint">Document relevant history for the doctor. Leave unknown information blank.</p>
                            {intakeNotes.map(([key, label, rows]) => <label className="nursing-textarea" key={key}>{label}
                              <textarea name={key} value={draft[key]} maxLength={10000} rows={rows}
                                onChange={(event) => { const value = event.target.value; setDraft((currentDraft) => ({ ...currentDraft, [key]: value })); }} />
                            </label>)}
                          </div>
                        </details>
                        {canEdit && history.length > 0 && <div className="nursing-history">
                          <strong>Saved intake history</strong>{history.map((record) => <span key={record.recordId}>Revision {record.revision} &middot; {record.recordState} &middot; {formatClinicCheckIn(record.recordedAt)}</span>)}
                        </div>}
                      </fieldset>
                    </div>
                    {hasUnsaved && canEdit && <p className="workspace-draft-state" role="status">Unsaved intake changes</p>}
                  </div>
                  <div className="nursing-form-actions" aria-label="Intake actions">
                    <button type="button" className="nursing-back-button" disabled={blocked} onClick={backToEncounters}>{onReturnToOverview && selected?.patientVisitId === targetVisitId ? "Back to Overview" : "Back to queue"}</button>
                    {canEdit && <button type="button" disabled={blocked || hasUnsaved} onClick={() => setDialog("release")}>Release intake</button>}
                    <button type="submit" disabled={blocked || !canEdit || Boolean(latest && !hasUnsaved && !hasInvalidMeasurementInput)}>{busy === "save" ? "Saving…" : "Save draft"}</button>
                    <button type="button" className="handoff" disabled={blocked || !canEdit || selected.assignedDoctorId === null}
                      onClick={() => { if (validateIntake()) { setError(""); setDialog("handoff"); } }}>Save &amp; Send to Doctor</button>
                  </div>
                </form>
              )}
          </>}
        </section>
      </div>
      <ConfirmDialog
        open={dialog !== null && Boolean(selected)}
        title={dialog === "shared" ? "Use existing vitals and send to Doctor?" : dialog === "handoff" ? "Send patient to doctor?" : "Release nursing claim?"}
        description={dialog === "shared"
          ? "Confirm that the original measurements are suitable for this consultation and that allergies and medications have been reviewed. The original signed intake remains unchanged. This closes nursing intake for this visit."
          : dialog === "handoff"
          ? "This saves any unsaved intake and sends the visit to the assigned Doctor. Nursing intake closes after handoff."
          : "This returns the encounter to the shared nursing queue. Saved intake revisions remain available to the next nurse."}
        eyebrow={dialog !== "release" ? "NURSING HANDOFF" : "CLAIM MANAGEMENT"}
        variant={dialog !== "release" ? "confirmation" : "warning"}
        icon={dialog !== "release" ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h15" /><path d="m13 5 7 7-7 7" />
        </svg> : undefined}

        details={selected ? [
          { label: "Patient", value: selected.patientName, icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8" r="3.3" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
          </svg> },
          { label: "Visit ID", value: `#${selected.patientVisitId}`, icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4.5h6M9 10h6M9 14h6" />
          </svg> },
          ...(dialog !== "release" ? [{ label: "Assigned doctor", value: selected.assignedDoctorName, icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="8" r="3" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 11l2 2 3.5-4" />
          </svg> }] : []),
        ] : []}
        cancelLabel={dialog !== "release" ? "Review intake" : "Keep claim"}
        confirmLabel={dialog !== "release" ? "Confirm & send" : "Release claim"}
        confirmIcon={dialog !== "release" ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h15" /><path d="m13 5 7 7-7 7" />
        </svg> : undefined}
        error={error || undefined}
        busy={busy !== null}
        busyLabel={dialog !== "release" ? "Saving and sending…" : "Releasing claim…"}
        onCancel={() => { setDialog(null); setError(""); }}
        onConfirm={() => { if (dialog === "shared") void commitShared(); else if (dialog === "handoff") void commit(true); else void release(); }}
      />
    </section>
  );
}

export default NursingWorkspace;
