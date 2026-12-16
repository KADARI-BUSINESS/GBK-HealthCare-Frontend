import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getReceptionFollowUps, type ReceptionFollowUpLifecycle } from "../../api/reception";
import ReceptionFollowUpActionDialog, { type FollowUpAction } from "./ReceptionFollowUpActionDialog";
import "../FollowUpScheduleRefinement.css";
import { effectiveFollowUpStatus, matchesScheduleFilter, compareScheduleDates, scheduleCards, scheduleFilters, type FollowUpScheduleFilter } from "../followUpSchedule";
import { followUpActions, parseFollowUpDate, receptionClinicDate, receptionFollowUpStatuses, searchLoadedFollowUps } from "./receptionFollowUpRules";

type Props = {
  clinicToday: string;
  checkInRevision: number;
  onCheckIn: (row: ReceptionFollowUpLifecycle, trigger: HTMLElement) => void;
  notification: ReactNode;
};

type FollowUpResult =
  | { key: string; rows: ReceptionFollowUpLifecycle[] }
  | { key: string; error: string };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
});
const dueLabels = { overdue: "Overdue", today: "Due today", upcoming: "Upcoming" };
const statusLabels: Record<string, string> = receptionFollowUpStatuses;

export default function ReceptionFollowUps({ clinicToday, checkInRevision, onCheckIn, notification }: Props) {
  const [status, setStatus] = useState<FollowUpScheduleFilter>("all");
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<FollowUpResult | null>(null);
  const [success, setSuccess] = useState("");
  const [action, setAction] = useState<{ row: ReceptionFollowUpLifecycle; kind: FollowUpAction; trigger: HTMLButtonElement } | null>(null);
  const filter = useRef<HTMLSelectElement>(null);
  const request = useRef<{ key: string; response: Promise<ReceptionFollowUpLifecycle[]> } | null>(null);
  const key = `${revision}:${checkInRevision}`;
  const loaded = result?.key === key ? result : null;
  const rows = loaded && "rows" in loaded ? loaded.rows : [];
  const visibleRows = searchLoadedFollowUps(rows, query).filter(row => matchesScheduleFilter(row, status, clinicToday))
    .sort((a,b) => compareScheduleDates(a,b,status) || a.followUpId - b.followUpId);

  useEffect(() => {
    let active = true;
    if (request.current?.key !== key) request.current = { key, response: getReceptionFollowUps() };
    void request.current.response.then((items) => {
      if (!Array.isArray(items)) throw new Error("Follow-up data is unavailable.");
      if (active) setResult({ key, rows: items });
    }).catch((cause) => {
      if (active) setResult({ key, error: cause instanceof Error ? cause.message : "Could not load follow-ups." });
    });
    return () => { active = false; };
  }, [key]);

  function openAction(row: ReceptionFollowUpLifecycle, kind: FollowUpAction, trigger: HTMLButtonElement) {
    const allowed = followUpActions(row, receptionClinicDate());
    if (kind === "cancel" ? allowed.canCancel : allowed.canMarkMissed) {
      setSuccess("");
      setAction({ row, kind, trigger });
    }
  }

  return (
    <>
      <header className="reception-command-header">
        <p>Check in returning patients and manage appointment attendance.</p>
      </header>
      {notification}
      <section className="reception-panel reception-follow-up-lifecycle" aria-labelledby="reception-follow-up-title">
        <div className="reception-panel-heading">
          <div>
            <h2 id="reception-follow-up-title">Follow-up records</h2>
            <p>Dates use India Standard Time. Check-in records arrival and preserves the clinical status.</p>
          </div>
        </div>
        <div className="staff-schedule-cards" aria-label="Follow-up status filters">
          {scheduleCards.map(card => <button type="button" key={card.value} aria-pressed={status === card.value} disabled={!loaded || "error" in loaded}
            className="staff-schedule-card" onClick={() => setStatus(card.value)}><span>{card.label}</span><strong>{loaded && "rows" in loaded ? rows.filter(row => matchesScheduleFilter(row, card.value, clinicToday)).length : "—"}</strong></button>)}
        </div>
        <div className="reception-follow-up-filters">
          <label>Schedule filter
            <select ref={filter} value={status} onChange={(event) => { setStatus(event.target.value as FollowUpScheduleFilter); }}>
              {scheduleFilters.map(({value,label}) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Search loaded records
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, patient ID, visit ID or follow-up ID" />
          </label>
          <button type="button" className="reception-secondary-button" disabled={!loaded} onClick={() => setRevision((value) => value + 1)}>Refresh follow-ups</button>
        </div>
        {success && <p className="reception-follow-up-success" role="status">{success}</p>}
        {!loaded ? <p className="reception-search-note" role="status">Loading follow-ups…</p>
          : "error" in loaded ? <p className="reception-search-error" role="alert">{loaded.error} Select Refresh follow-ups to try again.</p>
          : visibleRows.length === 0 ? <p className="reception-empty" role="status">
            {rows.length ? "No loaded records match this filter and search." : "No follow-ups were returned."}
          </p> : <>
            <p className="reception-search-note" role="status">Showing {visibleRows.length} of {rows.length} loaded {rows.length === 1 ? "record" : "records"}</p>
            <table className="reception-recent-table reception-follow-up-table" aria-labelledby="reception-follow-up-title" role="table">
              <thead role="rowgroup"><tr role="row">
                <th role="columnheader" scope="col">Patient</th>
                <th role="columnheader" scope="col">Scheduled date</th>
                <th role="columnheader" scope="col">Linked-visit Doctor</th>
                <th role="columnheader" scope="col">Status</th>
                <th role="columnheader" scope="col">Actions</th>
              </tr></thead>
              <tbody role="rowgroup">
                {visibleRows.map((row) => {
                  const allowed = followUpActions(row, clinicToday);
                  const scheduledDate = parseFollowUpDate(row.followUpDate);
                  const linked = row.checkedInVisitId != null;
                  const displayStatus = effectiveFollowUpStatus(row);
                  const hasActions = allowed.canCheckIn || allowed.canCancel || allowed.canMarkMissed;
                  const patientId = Number.isSafeInteger(row.patientId) && row.patientId > 0 ? `Patient ID ${row.patientId}` : null;
                  return <tr key={row.followUpId} role="row">
                    <th role="rowheader" scope="row" className="reception-recent-patient">
                      <strong>{row.patientName || "Name unavailable"}</strong>
                      <small>{[patientId, `Follow-up #${row.followUpId}`, `Original visit #${row.originalVisitId}`].filter(Boolean).join(" · ")}</small>
                    </th>
                    <td role="cell">
                      <span className="reception-recent-mobile-label" aria-hidden="true">Scheduled date</span>
                      {scheduledDate ? <time dateTime={row.followUpDate}>{dateFormat.format(scheduledDate)}</time> : "Date unavailable"}
                      {allowed.due && <span className="reception-follow-up-due" data-due={allowed.due}>{dueLabels[allowed.due]}</span>}
                    </td>
                    <td role="cell">
                      <span className="reception-recent-mobile-label" aria-hidden="true">Linked-visit Doctor</span>
                      {row.assignedDoctorName || (linked ? "Doctor unavailable" : "No linked visit")}
                    </td>
                    <td role="cell">
                      <span className="reception-recent-mobile-label" aria-hidden="true">Status</span>
                      <div className="reception-follow-up-statuses">
                        <span className="reception-follow-up-status" data-status={displayStatus}>{statusLabels[displayStatus] || displayStatus || "Status unavailable"}</span>
                      </div>
                      {linked && <small className="reception-follow-up-row-note">Linked visit #{row.checkedInVisitId}</small>}
                      {(row.cancellationReason || row.missedReason) && <small className="reception-follow-up-row-note">Reason: {row.cancellationReason || row.missedReason}</small>}
                    </td>
                    <td role="cell" className="reception-follow-up-row-actions">
                      <span className="reception-recent-mobile-label" aria-hidden="true">Actions</span>
                      {hasActions ? <div>
                        {allowed.canCheckIn && <button type="button" className="reception-secondary-button" aria-label={`Check in ${row.patientName}, follow-up ${row.followUpId}`}
                          onClick={(event) => onCheckIn(row, event.currentTarget)}>Check in</button>}
                        {allowed.canCancel && <button type="button" className="reception-secondary-button" aria-label={`Cancel follow-up ${row.followUpId} for ${row.patientName}`}
                          onClick={(event) => openAction(row, "cancel", event.currentTarget)}>Cancel</button>}
                        {allowed.canMarkMissed && <button type="button" className="reception-secondary-button" aria-label={`Mark follow-up ${row.followUpId} missed for ${row.patientName}`}
                          onClick={(event) => openAction(row, "missed", event.currentTarget)}>Mark missed</button>}
                      </div> : <span className="reception-follow-up-row-note">{displayStatus === "CHECKED_IN" || displayStatus === "IN_PROGRESS" ? "Awaiting consultation signing" : "Read-only"}</span>}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </>}
      </section>
      {action && <ReceptionFollowUpActionDialog row={action.row} action={action.kind} trigger={action.trigger} fallback={filter}
        onClose={() => setAction(null)} onSuccess={(message) => {
          setAction(null);
          setSuccess(message);
          setRevision((value) => value + 1);
        }} />}
    </>
  );
}
