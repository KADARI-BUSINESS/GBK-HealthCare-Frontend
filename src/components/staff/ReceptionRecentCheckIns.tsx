import { memo } from "react";
import type { RecentCheckIn } from "./recentCheckInHistory";

const confirmationTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return [parts[0], parts.length > 1 ? parts.at(-1) : undefined]
    .map((part) => part ? Array.from(part)[0] : "").join("").toLocaleUpperCase();
}

function initialStatusLabel(status: string | undefined) {
  switch (status) {
    case "WAITING":
    case "WAITING_FOR_NURSING": return "Waiting for nursing";
    case "CLAIMED": return "Claimed";
    case "HANDED_OFF": return "Handed off";
    default: return status?.trim();
  }
}

const unavailable = <span aria-label="Unavailable">—</span>;

function ReceptionRecentCheckIns({ entries }: { entries: RecentCheckIn[] }) {
  return (
    <section className="reception-panel reception-recent-check-ins" aria-labelledby="reception-recent-title">
      <div className="reception-panel-heading">
        <div>
          <h2 id="reception-recent-title">Recent check-ins</h2>
          <p id="reception-recent-note">This Reception session only. Nursing status is the value returned at confirmation.</p>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="reception-empty">Successful check-ins from this session will appear here.</p>
      ) : (
        <table className="reception-recent-table" aria-labelledby="reception-recent-title" aria-describedby="reception-recent-note" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">Patient</th>
              <th role="columnheader" scope="col">Confirmed at (IST)</th>
              <th role="columnheader" scope="col">Assigned doctor</th>
              <th role="columnheader" scope="col">Visit type</th>
              <th role="columnheader" scope="col">Priority</th>
              <th role="columnheader" scope="col">Status at confirmation</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {entries.map((entry) => {
              const name = entry.patientName?.trim();
              const demographics = [
                typeof entry.age === "number" && Number.isFinite(entry.age) && entry.age >= 0 ? `${entry.age} yrs` : null,
                entry.gender?.trim(),
              ].filter(Boolean).join(" · ");
              const patientId = Number.isSafeInteger(entry.patientId) && entry.patientId > 0 ? `ID ${entry.patientId}` : null;
              const priority = typeof entry.emergencyPriority === "boolean"
                ? <span className="reception-recent-priority" data-emergency={entry.emergencyPriority}>{entry.emergencyPriority ? "Emergency" : "Normal"}</span>
                : unavailable;
              const type = entry.encounterType === "NEW" ? "New visit" : entry.encounterType === "FOLLOW_UP" ? "Follow-up" : unavailable;
              return (
                <tr key={entry.visitId} role="row">
                  <th scope="row" role="rowheader" className="reception-recent-patient">
                    <div>
                      {name && <span className="reception-recent-initials" aria-hidden="true">{initialsFor(name)}</span>}
                      <div>
                        <strong>{name || "Name unavailable"}</strong>
                        {(patientId || demographics) && <small>{[patientId, demographics].filter(Boolean).join(" · ")}</small>}
                      </div>
                    </div>
                  </th>
                  <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Confirmed at (IST)</span><time dateTime={entry.confirmedAt}>{confirmationTime.format(new Date(entry.confirmedAt))}</time></td>
                  <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Assigned doctor</span>{entry.assignedDoctorName?.trim() || unavailable}</td>
                  <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Visit type</span>{type}</td>
                  <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Priority</span>{priority}</td>
                  <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Status at confirmation</span>{initialStatusLabel(entry.nursingQueueStatus) || unavailable}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default memo(ReceptionRecentCheckIns);
