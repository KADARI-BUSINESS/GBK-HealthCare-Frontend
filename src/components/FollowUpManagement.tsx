import { clinicCalendarDate, formatClinicDate } from "./common/clinicCalendarDate";
import { scheduleEffect } from "./common/scheduleEffect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FOLLOW_UP_API_URL } from "../config/api";
import { authenticatedFetch } from "../auth/session";
import { notifyDashboardStatsChanged } from "../dashboardStatsCache";
import EditFollowUpModal from "./EditFollowUpModal";
import ColumnVisibilityManager from "./common/ColumnVisibilityManager";
import { useColumnVisibility, type TableColumn } from "./common/columnVisibility";
import { useAppDialogs } from "./common/AppDialogContext";
import "./FollowUpManagement.css";
import "./FollowUpScheduleRefinement.css";
import { effectiveFollowUpStatus, matchesScheduleFilter, compareScheduleDates, matchesScheduleSearch, scheduleFilters, scheduleCards, followUpActionError, type FollowUpScheduleFilter } from "./followUpSchedule";

type PatientFollowUp = {
  id: number;
  visitId: number;
  patientId: number;
  followUpDate: string;
  followUpNotes?: string | null;
  status: string;
  createdAt?: string | null;
  completedAt?: string | null;
  checkedInVisitId?: number | null;
};

type FollowUpRow = {
  followUp: PatientFollowUp;
  patientName: string;
  previousVisitDate?: string;
};

type BulkFollowUpResponse = {
  patientId: number;
  patientName: string;
  followUpId: number;
  visitId: number;
  followUpDate: string;
  previousVisitDate: string | null;
  followUpNotes?: string | null;
  status: string;
  createdAt?: string | null;
  completedAt?: string | null;
  checkedInVisitId?: number | null;
};

type FollowUpFilter = FollowUpScheduleFilter;

type FollowUpManagementProps = {
  accessToken: string;
  doctorId: number;
  initialFollowUpId?: number;
  initialToday?: boolean;
  onOpenPatientHistory?: (visitId: number) => void;
};

const followUpColumns: TableColumn[] = [
  { id: "patient", label: "Patient", required: true }, { id: "patientId", label: "Patient ID", required: true },
  { id: "previousVisit", label: "Previous Visit" }, { id: "followUpDate", label: "Follow-up Date" },
  { id: "notes", label: "Notes" }, { id: "status", label: "Status" }, { id: "actions", label: "Actions", required: true },
];

function canEdit(followUp: PatientFollowUp) {
  return effectiveFollowUpStatus(followUp) === "SCHEDULED" && followUp.checkedInVisitId == null;
}

function formatStatus(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await authenticatedFetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Unable to load follow-up data (HTTP ${response.status}).`);
  }
  return (await response.json()) as T;
}

function FollowUpManagement({ accessToken, doctorId, initialFollowUpId, initialToday, onOpenPatientHistory }: FollowUpManagementProps) {
  const dialogs = useAppDialogs();
  const columns = useColumnVisibility("doctor", doctorId, "follow-ups", followUpColumns);
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [filter, setFilter] = useState<FollowUpFilter>(initialToday ? "today" : "upcoming");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const [editingRow, setEditingRow] = useState<FollowUpRow | null>(null);
  const [savingFollowUpIds, setSavingFollowUpIds] = useState<Set<number>>(() => new Set());
  const actionsInFlight = useRef(new Set<number>());
  const [actionError, setActionError] = useState("");
  const [targetMessage, setTargetMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [menuFollowUpId, setMenuFollowUpId] = useState<number | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuFollowUpId(null);
    setMenuPosition(null);
    if (restoreFocus) requestAnimationFrame(() => menuButtonRef.current?.focus());
  }, []);

  function openMenu(event: React.MouseEvent<HTMLButtonElement>, id: number) {
    if (menuFollowUpId === id) {
      closeMenu();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 208;
    const menuHeight = 148;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = rect.bottom + menuHeight + 8 <= window.innerHeight
      ? rect.bottom + 6
      : Math.max(8, rect.top - menuHeight - 6);
    menuButtonRef.current = event.currentTarget;
    setMenuPosition({ top, left });
    setMenuFollowUpId(id);
  }

  useEffect(() => {
    if (menuFollowUpId === null) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !menuButtonRef.current?.contains(target)) closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      }
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']:not(:disabled)");
      if (!items?.length) return;
      const current = Array.from(items).indexOf(document.activeElement as HTMLButtonElement);
      let next: number;
      if (event.key === "ArrowDown") next = (current + 1 + items.length) % items.length;
      else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = items.length - 1;
      else return;
      event.preventDefault();
      items[next].focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>("[role='menuitem']:not(:disabled)")?.focus());
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuFollowUpId, closeMenu]);

  const loadFollowUps = useCallback(async (signal: AbortSignal) => {
    setIsLoading(true);
    setErrorMessage("");
    try {
      const response = await getJson<BulkFollowUpResponse[]>(
        `${FOLLOW_UP_API_URL}/follow-ups`,
        signal,
      );
      if (!Array.isArray(response) || response.some(item => !item || !Number.isSafeInteger(item.followUpId) || typeof item.status !== "string" || typeof item.patientName !== "string" || typeof item.followUpDate !== "string")) {
        throw new Error("The server returned an unexpected follow-up list.");
      }
      const nextRows = response.map((item) => ({
        followUp: {
          id: item.followUpId,
          visitId: item.visitId,
          patientId: item.patientId,
          followUpDate: item.followUpDate,
          followUpNotes: item.followUpNotes,
          status: item.status,
          createdAt: item.createdAt,
          completedAt: item.completedAt,
          checkedInVisitId: item.checkedInVisitId,
        },
        patientName: item.patientName,
        previousVisitDate: item.previousVisitDate ?? undefined,
      }));
      nextRows.sort((a, b) =>
        b.followUp.followUpDate.localeCompare(a.followUp.followUpDate),
      );
      if (!signal.aborted) setRows(nextRows);
    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load follow-ups. Please try again.",
      );
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => scheduleEffect((signal) => { void loadFollowUps(signal); }), [accessToken, loadFollowUps, retry]);

  const visitedTarget = useRef<number | null>(null);
  useEffect(() => scheduleEffect(() => {
    if (!initialFollowUpId || isLoading || errorMessage || visitedTarget.current === initialFollowUpId) return;
    visitedTarget.current = initialFollowUpId;
    setFilter("all");
    const target = rows.find(({ followUp }) => followUp.id === initialFollowUpId);
    if (!target) {
      setTargetMessage("This follow-up no longer exists or is not accessible.");
      return;
    }
    setTargetMessage("");
    // Opening an activity target identifies the appointment without opening an editor.
    setPatientSearch("");
    window.requestAnimationFrame(() => document.getElementById(`follow-up-${initialFollowUpId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }), [initialFollowUpId, isLoading, errorMessage, rows]);

  const today = clinicCalendarDate();
  const statusCounts = useMemo(() => Object.fromEntries(scheduleCards.map(card => [card.value,
    rows.filter(({ followUp }) => matchesScheduleFilter(followUp, card.value, today)).length])), [rows, today]);
  const displayedRows = useMemo(() => rows
    .filter(({ followUp }) => matchesScheduleFilter(followUp, filter, today))
    .filter(({ followUp, patientName }) => matchesScheduleSearch(patientSearch, patientName, [followUp.patientId, followUp.id, followUp.visitId, followUp.checkedInVisitId]))
    .sort((a,b) => compareScheduleDates(a.followUp,b.followUp,filter) || a.followUp.id - b.followUp.id),
    [rows, today, patientSearch, filter]);

  function beginReschedule(row: FollowUpRow) {
    if (!canEdit(row.followUp)) return;
    setEditingRow(row);
    setActionError("");
  }

  async function updateFollowUp(
    row: FollowUpRow,
    action: { type: "reschedule"; draft: { followUpDate: string; followUpNotes: string } } | { type: "cancel"; reason: string },
  ): Promise<boolean> {
    const followUpId = row.followUp.id;
    if (actionsInFlight.current.has(followUpId)) return false;
    actionsInFlight.current.add(followUpId);
    setSavingFollowUpIds((current) => new Set(current).add(followUpId));
    setActionError("");
    try {
      const reschedule = action.type === "reschedule";
      const response = await authenticatedFetch(`${FOLLOW_UP_API_URL}/follow-ups/${followUpId}${reschedule ? "" : "/cancel"}`, {
        method: "PUT",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(reschedule ? action.draft : { reason: action.reason }),
      });
      if (!response.ok) {
        const message = followUpActionError(response.status, action.type);
        throw new Error(message);
      }
      const updated = await response.json() as PatientFollowUp;
      if (updated.id !== followUpId || updated.visitId !== row.followUp.visitId || updated.patientId !== row.followUp.patientId
        || (action.type === "reschedule" ? updated.status !== "SCHEDULED" || updated.followUpDate !== action.draft.followUpDate || (updated.followUpNotes ?? "").trim() !== action.draft.followUpNotes.trim() : updated.status !== "CANCELLED")) {
        throw new Error("The server did not confirm the expected follow-up. Refresh the schedule before retrying.");
      }
      setRows(current => current.map(item => item.followUp.id === followUpId ? { ...item, followUp: { ...item.followUp, ...updated } } : item));
      notifyDashboardStatsChanged();
      if (!reschedule) {
        setSuccessMessage("Follow-up cancelled.");
        window.setTimeout(() => setSuccessMessage(""), 4000);
      }
      setRetry((value) => value + 1);
      return true;
    } catch (error) {
      const safeError = error instanceof TypeError || error instanceof SyntaxError ? new Error("The change was not confirmed. Close this dialog and refresh the schedule before retrying.") : error;
      if (action.type === "reschedule") throw safeError;
      setActionError(
        safeError instanceof Error ? safeError.message : "Unable to cancel the follow-up.",
      );
      return false;
    } finally {
      actionsInFlight.current.delete(followUpId);
      setSavingFollowUpIds((current) => {
        const next = new Set(current);
        next.delete(followUpId);
        return next;
      });
    }
  }

  const menuRow = rows.find(item => item.followUp.id === menuFollowUpId);

  function requestCancellation(row: FollowUpRow) {
    if (!canEdit(row.followUp) || actionsInFlight.current.has(row.followUp.id)) return;
    closeMenu();
    void dialogs.form({
      title: "Cancel this follow-up?",
      description: `The scheduled follow-up for ${row.patientName} will be cancelled. Enter a reason to continue.`,
      variant: "danger",
      confirmLabel: "Cancel follow-up",
      busyLabel: "Cancelling follow-up…",
      fields: [{ name: "reason", label: "Reason for cancellation", type: "textarea", required: true }],
    }, values => updateFollowUp(row, { type: "cancel", reason: values.reason.trim() }));
  }

  function closeEditor() {
    const id = editingRow?.followUp.id;
    setEditingRow(null);
    requestAnimationFrame(() => {
      const button = document.getElementById(`edit-follow-up-${id}`) ?? document.getElementById("follow-up-filter");
      button?.focus();
    });
  }

  return (
    <section className="patient-records follow-up-management premium-followups">
      <header className="followup-workspace-header"><h2>Patient follow-ups</h2><span>Clinic date · {formatClinicDate(today)} · IST</span></header>
      <div className="pf-status-grid" aria-label="Follow-up status filters">
        {scheduleCards.map(item => (
          <button type="button" key={item.value} className={`pf-status-card pf-${item.value}`} aria-pressed={filter === item.value} disabled={isLoading || Boolean(errorMessage)} onClick={() => { setFilter(item.value); }}>
            <span>{item.label}</span><strong>{isLoading || errorMessage ? "—" : statusCounts[item.value]}</strong>
          </button>
        ))}
      </div>

      <div className="records-toolbar follow-up-toolbar">
        <input className="pf-search" type="search" aria-label="Search by patient name or exact patient, visit or follow-up ID" placeholder="Name, patient ID, visit ID or follow-up ID" value={patientSearch} onChange={event => setPatientSearch(event.target.value)} />
        <label className="follow-up-filter-label" htmlFor="follow-up-filter">
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <path d="M3 4h14l-5.5 6.2v4.3l-3 1.5v-5.8L3 4Z" />
          </svg>
          <span>Filters</span>
        </label>
        <select
          id="follow-up-filter"
          aria-label="Filter follow-ups"
          value={filter}
          onChange={(event) => { setFilter(event.target.value as FollowUpFilter); }}
          disabled={isLoading}
        >
          {scheduleFilters.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <button
          type="button"
          className="records-retry-button"
          onClick={() => setRetry((value) => value + 1)}
          disabled={isLoading}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <path d="M16.2 8A6.4 6.4 0 0 0 5 5.2L3.7 6.5M3.8 3.8v2.8h2.8M3.8 12A6.4 6.4 0 0 0 15 14.8l1.3-1.3m-.1 2.7v-2.8h-2.8" />
          </svg>
          Refresh
        </button>
        <ColumnVisibilityManager portal="doctor" columns={followUpColumns} isVisible={columns.isVisible} visibleCount={columns.visibleCount} onColumnVisibleChange={columns.setColumnVisible} onShowAll={columns.showAll} onReset={columns.resetToDefault} />
      </div>

      {isLoading && <p className="records-count" role="status">Loading follow-ups…</p>}
      {errorMessage && (
        <div className="records-message records-error" role="alert">
          <span>{errorMessage}</span>
          <button type="button" className="records-retry-button" onClick={() => setRetry((value) => value + 1)}>
            Retry
          </button>
        </div>
      )}
      {actionError && <div className="records-message records-error" role="alert">{actionError}</div>}
      {successMessage && <div className="follow-up-success-toast" role="status" aria-live="polite">{successMessage}</div>}
      {targetMessage && <div className="records-message records-error" role="status">{targetMessage}</div>}

      {!isLoading && !errorMessage && <div className="pf-list-heading"><h3>Follow-up schedule</h3><span>{displayedRows.length} matching records</span></div>}
      {!isLoading && !errorMessage && (
        <div className="table-wrapper">
          <table className={`records-table${columns.visibleCount < followUpColumns.length ? " column-visibility-customized" : ""}`}>
            <thead>
              <tr>
                {columns.isVisible("patient") && <th className="follow-up-col--patient">Patient</th>}{columns.isVisible("patientId") && <th className="follow-up-col--patient-id">Patient ID</th>}{columns.isVisible("previousVisit") && <th className="follow-up-col--previous-visit">Previous Visit</th>}{columns.isVisible("followUpDate") && <th className="follow-up-col--follow-up-date">Follow-up Date</th>}{columns.isVisible("notes") && <th className="follow-up-col--notes">Notes</th>}{columns.isVisible("status") && <th className="follow-up-col--status">Status</th>}{columns.isVisible("actions") && <th className="follow-up-col--actions">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {displayedRows.length === 0 ? (
                <tr><td colSpan={columns.visibleCount} className="empty-records">No follow-ups found for this filter.</td></tr>
              ) : displayedRows.map((row) => {
                const { followUp } = row;
                const displayStatus = effectiveFollowUpStatus(followUp);
                const isScheduled = displayStatus === "SCHEDULED";
                const isSaving = savingFollowUpIds.has(followUp.id);
                return (
                  <tr key={followUp.id} id={`follow-up-${followUp.id}`} className={followUp.id === initialFollowUpId ? "activity-target-row" : undefined}>
                    {columns.isVisible("patient") && <td className="follow-up-col--patient" data-label="Patient">{onOpenPatientHistory ? <button type="button" className="pf-patient-link" onClick={() => onOpenPatientHistory(followUp.visitId)} aria-label={`Open originating visit ${followUp.visitId} for ${row.patientName}`}>{row.patientName}<span aria-hidden="true"> ↗</span></button> : row.patientName}</td>}
                    {columns.isVisible("patientId") && <td className="follow-up-col--patient-id" data-label="Patient ID">{followUp.patientId}</td>}
                    {columns.isVisible("previousVisit") && <td className="follow-up-col--previous-visit" data-label="Previous Visit"><span className="follow-up-date-text">{formatClinicDate(row.previousVisitDate)}</span><small className="schedule-id">Visit #{followUp.visitId}</small></td>}
                    {columns.isVisible("followUpDate") && <td className="follow-up-col--follow-up-date" data-label="Follow-up Date"><time className="follow-up-date-text" dateTime={followUp.followUpDate}>{formatClinicDate(followUp.followUpDate)}</time><small className="schedule-id">Follow-up #{followUp.id}</small></td>}
                    {columns.isVisible("notes") && <td className="follow-up-col--notes" data-label="Notes">
                      {followUp.followUpNotes ? <button type="button" className="follow-up-notes-preview"
                        aria-label={`Read follow-up notes for ${row.patientName}`}
                        onClick={() => void dialogs.alert({
                          title: "Follow-up notes",
                          description: row.patientName,
                          children: <p className="follow-up-full-notes">{followUp.followUpNotes}</p>,
                        })}>
                        <span>{followUp.followUpNotes}</span>
                        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13v8h-7l-3.5 3v-3H3.5z" /></svg>
                      </button> : "—"}
                    </td>}
                    {columns.isVisible("status") && <td className="follow-up-col--status" data-label="Status">
                      <span className={`follow-up-badge follow-up-badge--${displayStatus.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                        {formatStatus(displayStatus)}
                      </span>
                      {followUp.checkedInVisitId != null && <small className="schedule-id">Linked visit #{followUp.checkedInVisitId}</small>}
                      {isScheduled && followUp.followUpDate < today && <span className="follow-up-overdue-indicator">Overdue</span>}
                    </td>}
                    {columns.isVisible("actions") && <td className="follow-up-col--actions" data-label="Actions">
                      <div className="follow-up-row-actions">
                        {canEdit(followUp) && <button type="button" id={`edit-follow-up-${followUp.id}`} className="follow-up-edit-button"
                          aria-label={`Edit follow-up for ${row.patientName}`} onClick={() => beginReschedule(row)} disabled={isSaving}>
                          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 12 8-8 3 3-8 8-4 1zM11 5l3 3" /></svg>
                          Reschedule
                        </button>}
                        {canEdit(followUp) ? <button
                          type="button"
                          className="follow-up-kebab-trigger"
                          aria-label={`Actions for ${row.patientName} follow-up`}
                          aria-haspopup="menu"
                          aria-expanded={menuFollowUpId === followUp.id}
                          aria-controls={menuFollowUpId === followUp.id ? `follow-up-menu-${followUp.id}` : undefined}
                          disabled={isSaving}
                          onClick={(event) => openMenu(event, followUp.id)}
                          onKeyDown={(event) => {
                            if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              if (menuFollowUpId !== followUp.id) openMenu(event as unknown as React.MouseEvent<HTMLButtonElement>, followUp.id);
                            }
                          }}
                        >
                          <span aria-hidden="true">⋮</span>
                        </button> : <small className="schedule-id">{displayStatus === "CHECKED_IN" || displayStatus === "IN_PROGRESS" ? "Completes after signing" : "Read-only"}</small>}
                      </div>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {menuFollowUpId !== null && menuPosition && menuRow && createPortal(
        <div ref={menuRef} id={`follow-up-menu-${menuFollowUpId}`} className="follow-up-action-menu" role="menu" aria-label={`Follow-up actions for ${menuRow.patientName}`} style={{ top: menuPosition.top, left: menuPosition.left }}>
          <button type="button" role="menuitem" className="is-danger" disabled={!canEdit(menuRow.followUp) || savingFollowUpIds.has(menuFollowUpId)} onClick={() => requestCancellation(menuRow)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-7 4 4 4m0-4-4 4"/></svg><span>Cancel follow-up</span>
          </button>
        </div>, document.body,
      )}
      {editingRow && <EditFollowUpModal
        key={editingRow.followUp.id}
        patientName={editingRow.patientName}
        patientId={editingRow.followUp.patientId}
        previousVisitDate={editingRow.previousVisitDate}
        initialDraft={{ followUpDate: editingRow.followUp.followUpDate, followUpNotes: editingRow.followUp.followUpNotes ?? "" }}
        onClose={closeEditor}
        onSave={async (draft) => {
          if (!await updateFollowUp(editingRow, { type: "reschedule", draft })) {
            throw new Error("This follow-up is already being updated.");
          }
        }}
      />}
    </section>
  );
}

export default FollowUpManagement;
