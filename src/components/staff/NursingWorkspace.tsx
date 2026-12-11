import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  claimNursingEncounter, getNursingIntakeContext, getNursingIntakes, getNursingQueue,
  handoffNursingEncounter, NursingRequestError, releaseNursingClaim, saveNursingIntake,
  type NursingHandoff, type NursingIntake, type NursingIntakeContext, type NursingIntakeDraft, type NursingQueueItem,
} from "../../api/nursing";
import ConfirmDialog from "../common/ConfirmDialog";
import { useClinicalDraftGuard, type ClinicalLeaveGuard } from "../common/useClinicalDraftGuard";
import { draftFromIntake, emptyNursingDraft, matchesNewNursingRevision, sameNursingDraft } from "./nursingIntakeDraft";
import { filterNursingQueue, type NursingPriorityFilter } from "./nursingQueueFilters";
import { formatClinicCheckIn, formatQueueElapsed } from "./queueTime";
import "./NursingWorkspace.css";

const vitals = [
  ["bpSystolic", "Systolic BP (mmHg)", 40, 300, 1],
  ["bpDiastolic", "Diastolic BP (mmHg)", 20, 200, 1],
  ["pulseRate", "Pulse (bpm)", 20, 250, 1],
  ["oxygenSaturation", "Oxygen saturation (%)", 1, 100, 1],
  ["respiratoryRate", "Respiratory rate (breaths/min)", 4, 80, 1],
  ["weightKg", "Weight (kg)", 0.5, 500, 0.1],
] as const;
const height = ["heightCm", "Height (cm)", 20, 250, 0.1] as const;
const intakeNotes = [
  ["allergies", "Allergies", 2],
  ["medicationReconciliation", "Current medications", 2],
  ["nursingNotes", "Nursing notes", 3],
] as const;

type TemperatureUnit = "F" | "C";

const temperatureRanges = { F: { min: 77, max: 113 }, C: { min: 25, max: 45 } };

function fahrenheitToCelsius(value: number) {
  return Number(((value - 32) * 5 / 9).toFixed(2));
}

function displayTemperature(celsius: number | null, unit: TemperatureUnit) {
  if (celsius === null) return "";
  if (unit === "C") return String(celsius);

  const exact = celsius * 9 / 5 + 32;
  const tenth = Number(exact.toFixed(1));
  return String(fahrenheitToCelsius(tenth) === celsius ? tenth : Number(exact.toFixed(3)));
}

function IntakeTemperature({ celsius, onChange }: { celsius: number | null; onChange: (value: number | null) => void }) {
  const [unit, setUnit] = useState<TemperatureUnit>("F");
  const [entry, setEntry] = useState<{ text: string; celsius: number | null } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = entry && entry.celsius === celsius;
  const { min, max } = temperatureRanges[unit];

  return (
    <div className="nursing-temperature">
      <div className="nursing-temperature-label">
        <label htmlFor="intake-temperature">Temperature</label>
        <select aria-label="Temperature unit" value={unit} onChange={(event) => {
          if (!input.current?.reportValidity()) return;
          setEntry(null);
          setUnit(event.target.value === "C" ? "C" : "F");
        }}>
          <option value="F">&deg;F</option>
          <option value="C">&deg;C</option>
        </select>
      </div>
      <input ref={input} id="intake-temperature" name="temperatureC" type="number" inputMode="decimal"
        min={min} max={max} step={editing ? 0.1 : "any"} value={editing ? entry.text : displayTemperature(celsius, unit)}
        aria-describedby="intake-temperature-unit" onChange={(event) => {
          const text = event.target.value;
          const numeric = event.target.valueAsNumber;
          const value = text === "" ? null : unit === "F" ? fahrenheitToCelsius(numeric) : numeric;
          setEntry({ text, celsius: value });
          onChange(value);
        }} />
      <span id="intake-temperature-unit" className="nursing-temperature-unit">{unit === "F" ? "Degrees Fahrenheit" : "Degrees Celsius"}</span>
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

function NursingWorkspace({ staffId, leaveGuard, targetVisitId, onHandoffComplete }: {
  staffId: number;
  leaveGuard: ClinicalLeaveGuard;
  targetVisitId?: number;
  onHandoffComplete: () => void;
}) {
  const [queue, setQueue] = useState<NursingQueueItem[]>([]);
  const [queueState, setQueueState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [selected, setSelected] = useState<NursingQueueItem | null>(null);
  const [context, setContext] = useState<NursingIntakeContext | null>(null);
  const [history, setHistory] = useState<NursingIntake[] | null>(null);
  const [draft, setDraft] = useState(emptyNursingDraft);
  const [target, setTarget] = useState<NursingIntakeContext | "unavailable" | null>(null);
  const [dialog, setDialog] = useState<"handoff" | "release" | null>(null);
  const [uncertain, setUncertain] = useState<Uncertain | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [queueSearch, setQueueSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<NursingPriorityFilter>("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const mounted = useRef(false);
  const operation = useRef<Operation | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const intakeHeading = useRef<HTMLHeadingElement>(null);

  const current = queue.find((item) => item.queueEntryId === selected?.queueEntryId
    && item.patientVisitId === selected.patientVisitId);
  const latest = history?.at(-1);
  const ownsActiveClaim = queueState === "ready" && ownsClaim(current, staffId);
  const canEdit = Boolean(ownsActiveClaim && context?.ownedByCurrentNurse && history
    && (!latest || latest.recordState === "DRAFT"));
  const hasUnsaved = Boolean(history && !sameNursingDraft(draft, latest ? draftFromIntake(latest) : emptyNursingDraft()));
  const doctorOptions = [...new Map(queue.filter((item) => item.assignedDoctorId !== null)
    .map((item) => [String(item.assignedDoctorId), item.assignedDoctorName] as const))]
    .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  const visibleQueue = filterNursingQueue(queue, staffId, {
    search: queueSearch, priority: priorityFilter, assignedDoctor: doctorFilter,
  });
  useClinicalDraftGuard(hasUnsaved || uncertain !== null, busy !== null || dialog !== null, leaveGuard);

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
      const match = targetResult.value;
      setTarget(match);
      if (match?.status !== "CLAIMED" || !match.ownedByCurrentNurse) return;
      const item = rows?.find((row) => row.patientVisitId === match.patientVisitId
        && row.queueEntryId === match.queueEntryId && ownsClaim(row, staffId));
      if (!item) return;

      // Treat automatic opening like a manual open while the claimed intake is loading.
      operation.current = "open";
      setBusy("open");
      setSelected(item);
      try {
        const records = await readHistory(item);
        if (signal.aborted) return;
        setContext(match);
        setHistory(records);
        setDraft(records.length ? draftFromIntake(records[records.length - 1]) : emptyNursingDraft());
        requestAnimationFrame(() => intakeHeading.current?.focus());
      } catch {
        if (!signal.aborted) {
          setTarget("unavailable");
          setError("The requested intake could not be opened. Select Open intake to retry.");
        }
      } finally {
        if (!signal.aborted) { operation.current = null; setBusy(null); }
      }
    }

    void load();
    return () => { mounted.current = false; controller.abort(); };
  }, [staffId, targetVisitId]);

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
  }

  function clearSelected() {
    setSelected(null);
    setContext(null);
    setHistory(null);
    setDraft(emptyNursingDraft());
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
    setSelected(item);
    setContext(null);
    setHistory(null);
    setDraft(emptyNursingDraft());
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
          const targetItem = rows.find((row) => row.queueEntryId === status.queueEntryId
            && row.patientVisitId === targetVisitId && ownsClaim(row, staffId));
          if (!selected && targetItem && status.status === "CLAIMED" && status.ownedByCurrentNurse) {
            await openClaimed(targetItem, status);
          } else if (selected?.patientVisitId === targetVisitId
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
    if (!form.current?.reportValidity()) return false;
    if (draft.bpSystolic !== null && draft.bpDiastolic !== null && draft.bpSystolic <= draft.bpDiastolic) {
      setError("Systolic blood pressure must be greater than diastolic blood pressure.");
      form.current.querySelector<HTMLElement>("[name=bpSystolic]")?.focus();
      return false;
    }
    return true;
  }

  async function commit(send: boolean) {
    if (!selected || !canEdit || uncertain || !history || !start(send ? "handoff" : "save")) return;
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
    onHandoffComplete();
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
    if (canEdit && !busy && !uncertain && validateIntake()) void commit(false);
  }

  function backToEncounters() {
    if (blocked || leaveGuard.current?.() === false) return;
    clearSelected();
    setSuccess("");
    setError("");
  }

  function patientInitials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  }

  const targetItem = target && target !== "unavailable"
    ? queue.find((row) => row.patientVisitId === target.patientVisitId && row.queueEntryId === target.queueEntryId)
    : undefined;
  const bmi = draft.heightCm && draft.weightKg ? (draft.weightKg / ((draft.heightCm / 100) ** 2)).toFixed(1) : "—";
  const blocked = busy !== null || uncertain !== null || dialog !== null;

  const hasAdditionalNotes = draft.heightCm !== null || intakeNotes.some(([key]) => draft[key].trim());
  const encounterDetails = selected && (
    <aside className="nursing-complaint" aria-labelledby="nursing-complaint-title">
      <h4 id="nursing-complaint-title">Patient-reported complaints</h4>
      <p className="nursing-complaint-text">{context?.patientReportedComplaints?.trim() ? context.patientReportedComplaints : "Not recorded"}</p>
      <dl className="nursing-encounter-status">
        <div><dt>Status</dt><dd>{context?.status === "HANDED_OFF" ? "Handed off"
          : context?.status === "CLAIMED" ? "Claimed" : context?.status === "WAITING" ? "Waiting" : "Unconfirmed"}</dd></div>
        <div><dt>Priority</dt><dd>{(current ?? selected).emergencyPriority ? "Emergency" : "Routine"}</dd></div>
      </dl>
      {(current ?? selected).emergencyNote?.trim() && <p className="nursing-emergency-alert"><strong>Emergency note</strong> {(current ?? selected).emergencyNote}</p>}
    </aside>
  );

  function vitalInput([key, label, min, max, step]: (typeof vitals)[number] | typeof height) {
    return <label key={key}>{label}<input name={key} type="number" min={min} max={max} step={step} value={draft[key] ?? ""}
      onChange={(event) => { const value = event.target.value; setDraft((currentDraft) => ({ ...currentDraft, [key]: value === "" ? null : Number(value) })); }} /></label>;
  }

  function queueAction(item: NursingQueueItem) {
    if (item.status === "WAITING") {
      return <button type="button" disabled={blocked}
        onClick={() => { if (leaveGuard.current?.() !== false) void choose(item); }}>Start intake</button>;
    }
    if (ownsClaim(item, staffId)) {
      const intakeOpen = selected?.queueEntryId === item.queueEntryId && canEdit;
      return <button type="button" disabled={blocked || intakeOpen}
        onClick={() => { if (leaveGuard.current?.() !== false) void choose(item); }}>{intakeOpen ? "Intake open" : "Continue intake"}</button>;
    }
    return <span className="nursing-handoff-label">{item.status === "HANDED_OFF" ? "Handed off" : "Claimed by another nurse"}</span>;
  }
  return (
    <section className="nursing-workspace" aria-labelledby={selected ? undefined : "nursing-title"}>
      {!selected && <div className="nursing-intro">
        <div><h2 id="nursing-title">Intake queue</h2><p>Claim an encounter, complete intake, and send it to the assigned Doctor.</p></div>
        <button type="button" onClick={() => void refresh()} disabled={busy !== null}>{uncertain ? "Check server status" : "Refresh queue"}</button>
      </div>}
      {targetVisitId !== undefined && !selected && <section className="nursing-target" aria-label="Check-in visit">
        <div className="nursing-target-context"><strong>{targetItem?.patientName || `Check-in visit #${targetVisitId}`}</strong>
          {targetItem && <span>Patient #{targetItem.patientId} · Visit #{targetItem.patientVisitId} · {targetItem.assignedDoctorName || "Unassigned doctor"}</span>}
          {targetItem?.emergencyPriority && <span className="nursing-priority"><i aria-hidden="true" />Emergency priority</span>}
          <p role="status">{target === "unavailable" ? "This visit is unavailable in Nursing. Refresh or review the active queue."
            : !target ? "Checking encounter status…"
              : target.status === "HANDED_OFF" ? "This encounter has already been sent to the Doctor."
                : target.status === "CLAIMED" && !target.ownedByCurrentNurse ? "This encounter is claimed by another nurse."
                  : !targetItem ? "Refresh the queue to confirm this encounter is still available."
                    : target.status === "WAITING" ? "Start intake for this confirmed check-in." : "Your claim is active."}</p>
        </div>
      </section>}
      {error && <p className="staff-inline-error" role="alert">{error}</p>}
      {success && <p className="nursing-success" role="status">{success}</p>}
      <div className="nursing-layout" data-intake-open={selected !== null}>
        <section className="nursing-queue-panel" aria-label="Shared nursing queue">
          <header><h3>Active encounters</h3><span>{queueState === "ready" ? `${queue.length} active` : queueState === "loading" ? "Loading" : "Unavailable"}</span></header>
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
                          onClick={() => setPriorityFilter(value)}>{label}</button>)}
                    </div>
                    <label className="nursing-doctor-filter">Assigned doctor
                      <select value={doctorFilter} onChange={(event) => setDoctorFilter(event.target.value)}>
                        <option value="all">All doctors</option>
                        <option value="unassigned">Unassigned</option>
                        {doctorOptions.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="nursing-queue-scope" role="status">
                    Showing {visibleQueue.length} of {queue.length} active encounters returned by the nursing queue.
                  </p>
                  {visibleQueue.length === 0 ? <p className="nursing-state">No active encounters match these search and filter settings.</p>
                    : <table className="nursing-queue-table">
                      <thead><tr><th scope="col">Patient</th><th scope="col">Visit ID</th><th scope="col">Assigned doctor</th>
                        <th scope="col">Check-in</th><th scope="col">Waiting</th><th scope="col">Priority</th>
                        <th scope="col">Intake status</th><th scope="col">Action</th></tr></thead>
                      <tbody>{visibleQueue.map((item) => <tr key={item.queueEntryId}
                        className={item.patientVisitId === targetVisitId ? "is-target" : undefined}>
                        <th scope="row" data-label="Patient"><span className="nursing-patient-cell">
                          <span className="nursing-patient-initials" aria-hidden="true">{patientInitials(item.patientName)}</span>
                          <span><strong>{item.patientName}</strong><small>Patient #{item.patientId}</small></span>
                        </span></th>
                        <td data-label="Visit ID">#{item.patientVisitId}</td>
                        <td data-label="Assigned doctor">{item.assignedDoctorName || "Unassigned"}</td>
                        <td data-label="Check-in">{formatClinicCheckIn(item.checkedInAt)}</td>
                        <td data-label="Waiting">{formatQueueElapsed(item.waitingSeconds)}</td>
                        <td data-label="Priority">{item.emergencyPriority
                          ? <span className="nursing-priority"><i aria-hidden="true" />Emergency</span> : <span className="nursing-routine">Routine</span>}</td>
                        <td data-label="Intake status"><span className={`nursing-intake-status is-${item.status.toLowerCase()}`}>
                          {item.status === "WAITING" ? "Waiting for intake" : ownsClaim(item, staffId) ? "Claimed by you" : item.status === "HANDED_OFF" ? "Handed off" : "Claimed by another nurse"}
                        </span></td>
                        <td data-label="Action">{queueAction(item)}</td>
                      </tr>)}</tbody>
                    </table>}
                </>}
        </section>

        <section className="nursing-intake-panel" aria-label="Nursing intake form">
          {!selected ? <p className="nursing-state">Claim or open an encounter to record intake.</p> : <>
            <header className="nursing-patient-context">
              <div className="nursing-patient-identity">
                <span className="nursing-patient-initials" aria-hidden="true">{patientInitials(selected.patientName)}</span>
                <div>
                  <h3 ref={intakeHeading} tabIndex={-1}>{selected.patientName}</h3>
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
                ? busy ? "Loading intake…" : "Open the intake from the queue to try again."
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
                    <div className="nursing-clinical-grid">
                      <fieldset className="nursing-intake-fields" aria-label="Clinical measurements and notes" disabled={blocked || !canEdit}>
                        <div className="nursing-vitals">
                          <h4>Vital signs</h4>
                          <div className="nursing-vitals-grid">
                            {vitals.slice(0, 3).map(vitalInput)}
                            <IntakeTemperature key={selected.queueEntryId} celsius={draft.temperatureC}
                              onChange={(temperatureC) => setDraft((currentDraft) => ({ ...currentDraft, temperatureC }))} />
                            {vitals.slice(3).map(vitalInput)}
                          </div>
                        </div>
                        <details className="nursing-additional-notes" key={selected.queueEntryId}>
                          <summary>Additional clinical notes{hasAdditionalNotes && <span>Information recorded</span>}</summary>
                          <div className="nursing-notes-content">
                            {intakeNotes.map(([key, label, rows]) => <label className="nursing-textarea" key={key}>{label}
                              <textarea name={key} value={draft[key]} maxLength={10000} rows={rows}
                                onChange={(event) => { const value = event.target.value; setDraft((currentDraft) => ({ ...currentDraft, [key]: value })); }} />
                            </label>)}
                            <h4>Additional measurements</h4>
                            <div className="nursing-vitals-grid">{vitalInput(height)}
                              <p className="nursing-bmi">Calculated BMI <strong>{bmi}</strong></p>
                            </div>
                          </div>
                        </details>
                        {canEdit && history.length > 0 && <div className="nursing-history">
                          <strong>Saved intake history</strong>{history.map((record) => <span key={record.recordId}>Revision {record.revision} &middot; {record.recordState} &middot; {formatClinicCheckIn(record.recordedAt)}</span>)}
                        </div>}
                      </fieldset>
                      {encounterDetails}
                    </div>
                    {hasUnsaved && canEdit && <p className="workspace-draft-state" role="status">Unsaved intake changes</p>}
                  </div>
                  <div className="nursing-form-actions" aria-label="Intake actions">
                    <button type="button" className="nursing-back-button" disabled={blocked} onClick={backToEncounters}>Back to encounters</button>
                    {canEdit && <button type="button" disabled={blocked || hasUnsaved} onClick={() => setDialog("release")}>Release claim</button>}
                    <button type="submit" disabled={blocked || !canEdit || Boolean(latest && !hasUnsaved)}>{busy === "save" ? "Saving…" : "Save intake"}</button>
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
        title={dialog === "handoff" ? "Send to the assigned Doctor?" : "Release nursing claim?"}
        description={dialog === "handoff"
          ? "This saves any unsaved intake and sends the visit to the assigned Doctor. Nursing intake closes after handoff."
          : "This returns the encounter to the shared nursing queue. Saved intake revisions remain available to the next nurse."}
        cancelLabel={dialog === "handoff" ? "Cancel" : "Keep claim"}
        confirmLabel={dialog === "handoff" ? "Confirm send to Doctor" : "Release claim"}
        busy={busy !== null}
        busyLabel={dialog === "handoff" ? "Saving and sending…" : "Releasing claim…"}
        onCancel={() => { setDialog(null); setError(""); }}
        onConfirm={() => { if (dialog === "handoff") void commit(true); else void release(); }}
      >
        {selected && <div className="confirm-dialog__details">
          <div className="confirm-dialog__detail"><span>Patient name</span><strong>{selected.patientName}</strong></div>
          <div className="confirm-dialog__detail"><span>Visit ID</span><strong>#{selected.patientVisitId}</strong></div>
          {dialog === "handoff" && <div className="confirm-dialog__detail"><span>Assigned Doctor</span><strong>{selected.assignedDoctorName}</strong></div>}
          {error && <p className="confirm-dialog__error" role="alert">{error}</p>}
        </div>}
      </ConfirmDialog>
    </section>
  );
}

export default NursingWorkspace;
