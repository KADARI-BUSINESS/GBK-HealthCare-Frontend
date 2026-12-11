import { useMemo, useState, type KeyboardEvent } from "react";
import DatePicker from "./common/DatePicker";
import PatientClinicalReportEmail from "./PatientClinicalReportEmail";

export type Patient = {
  id: number;
  fullName: string;
  age: number | null;
  gender: string | null;
  visitDate: string | null;
  phone: string | null;
  email?: string | null;
  doctor: string | null;
};

export type PatientVisit = {
  id: number;
  patientId: number;
  visitNumber: number;
  visitDate: string | null;
  followUpDate?: string | null;
  followUpNotes?: string | null;
  chiefComplaints?: string | null;
  presentIllness?: string | null;
  generalExamination?: string | null;
  heartExamination?: string | null;
  lungsExamination?: string | null;
  abdomenExamination?: string | null;
  rectalExamination?: string | null;
  temperature?: number | null;
  pulseRate?: number | null;
  spo2?: number | null;
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  doctor?: string | null;
  diagnosis?: string | null;
  treatmentPlan?: string | null;
  createdAt?: string | null;
};

export type PatientFollowUp = {
  id: number;
  visitId: number;
  patientId: number;
  followUpDate: string;
  followUpNotes?: string | null;
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | string;
  createdAt?: string | null;
  completedAt?: string | null;
};

type HistoryTab = "visits" | "vitals" | "reports";
type VitalMetricId = "blood-pressure" | "pulse" | "temperature" | "oxygen";

type Props = {
  patient: Patient;
  visits: PatientVisit[];
  isLoadingVisits: boolean;
  visitError: string;
  followUpLoadError: string;
  followUpsByVisit: Record<number, PatientFollowUp[]>;
  accessToken: string;
  initialVisitId?: number;
  followUpDateInputs: Record<number, string>;
  followUpNoteInputs: Record<number, string>;
  savingFollowUpVisitId: number | null;
  followUpSaveMessages: Record<number, string>;
  formatDate: (date?: string | null) => string;
  onBack: () => void;
  onRetryVisits: () => void;
  onFollowUpDateChange: (visitId: number, date: string) => void;
  onFollowUpNotesChange: (visitId: number, notes: string) => void;
  onScheduleFollowUp: (visit: PatientVisit) => void;
};

type VitalSeries = {
  id: string;
  label: string;
  color: string;
  getValue: (visit: PatientVisit) => number | null | undefined;
};

type VitalMetric = {
  id: VitalMetricId;
  label: string;
  unit: string;
  series: VitalSeries[];
};

const vitalMetrics: VitalMetric[] = [
  {
    id: "blood-pressure",
    label: "Blood pressure",
    unit: "mmHg",
    series: [
      { id: "systolic", label: "Systolic", color: "#7047D7", getValue: (visit) => visit.bpSystolic },
      { id: "diastolic", label: "Diastolic", color: "#1C7F8C", getValue: (visit) => visit.bpDiastolic },
    ],
  },
  {
    id: "pulse",
    label: "Pulse",
    unit: "bpm",
    series: [{ id: "pulse", label: "Pulse", color: "#7047D7", getValue: (visit) => visit.pulseRate }],
  },
  {
    id: "temperature",
    label: "Temperature",
    unit: "°F",
    series: [{ id: "temperature", label: "Temperature", color: "#7047D7", getValue: (visit) => visit.temperature }],
  },
  {
    id: "oxygen",
    label: "Oxygen saturation",
    unit: "%",
    series: [{ id: "oxygen", label: "SpO₂", color: "#7047D7", getValue: (visit) => visit.spo2 }],
  },
];

function isMeasurement(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function patientInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
}

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function visitSortDescending(left: PatientVisit, right: PatientVisit) {
  const dateOrder = (right.visitDate ?? "").localeCompare(left.visitDate ?? "");
  return dateOrder || right.visitNumber - left.visitNumber || right.id - left.id;
}

function visitSortAscending(left: PatientVisit, right: PatientVisit) {
  return -visitSortDescending(left, right);
}

function PatientVitalTrend({
  metric,
  visits,
  formatDate,
}: {
  metric: VitalMetric;
  visits: PatientVisit[];
  formatDate: Props["formatDate"];
}) {
  const chartVisits = useMemo(() => [...visits].sort(visitSortAscending), [visits]);
  const chartWidth = 1000;
  const chartHeight = 280;
  const chartPadding = { left: 58, right: 24, top: 24, bottom: 56 };
  const plotWidth = chartWidth - chartPadding.left - chartPadding.right;
  const plotHeight = chartHeight - chartPadding.top - chartPadding.bottom;
  const values = metric.series.flatMap((series) =>
    chartVisits.map((visit) => series.getValue(visit)).filter(isMeasurement),
  );
  const dataMin = values.reduce((minimum, value) => Math.min(minimum, value), Number.POSITIVE_INFINITY);
  const dataMax = values.reduce((maximum, value) => Math.max(maximum, value), Number.NEGATIVE_INFINITY);
  const padding = dataMin === dataMax ? Math.max(Math.abs(dataMin) * 0.05, 1) : (dataMax - dataMin) * 0.12;
  const min = dataMin - padding;
  const max = dataMax + padding;
  const pointX = (index: number) => chartPadding.left + (chartVisits.length < 2 ? plotWidth / 2 : (index / (chartVisits.length - 1)) * plotWidth);
  const pointY = (value: number) => chartPadding.top + ((max - value) / (max - min)) * plotHeight;
  const formatValue = (value: number) => `${value} ${metric.unit}`;
  const tickIndices = [...new Set([0, Math.floor((chartVisits.length - 1) / 4), Math.floor((chartVisits.length - 1) / 2), Math.floor(((chartVisits.length - 1) * 3) / 4), chartVisits.length - 1])]
    .filter((index) => index >= 0);

  function seriesPath(series: VitalSeries) {
    let activeSegment = false;
    return chartVisits.map((visit, index) => {
      const value = series.getValue(visit);
      if (!isMeasurement(value)) {
        activeSegment = false;
        return "";
      }
      const command = activeSegment ? "L" : "M";
      activeSegment = true;
      return `${command}${pointX(index)},${pointY(value)}`;
    }).filter(Boolean).join(" ");
  }

  if (values.length === 0) {
    return <p className="patient-history-state">No recorded {metric.label.toLowerCase()} measurements are available.</p>;
  }

  return (
    <div className="patient-vital-trend">
      <div className="patient-vital-legend" aria-label={`${metric.label} series`}>
        {metric.series.map((series) => (
          <span key={series.id}><i style={{ backgroundColor: series.color }} />{series.label}</span>
        ))}
      </div>
      <svg className="patient-vital-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} role="img" aria-label={`${metric.label} trend in ${metric.unit}; dates are chronological`}>
        {[0, 0.5, 1].map((fraction) => {
          const y = chartPadding.top + fraction * plotHeight;
          const value = max - fraction * (max - min);
          return (
            <g key={fraction}>
              <line x1={chartPadding.left} x2={chartWidth - chartPadding.right} y1={y} y2={y} className="patient-vital-gridline" />
              <text x={chartPadding.left - 10} y={y + 4} textAnchor="end" className="patient-vital-axis-label">{Number(value.toPrecision(4))}</text>
            </g>
          );
        })}
        {metric.series.map((series) => (
          <g key={series.id}>
            <path d={seriesPath(series)} fill="none" stroke={series.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="patient-vital-line" />
            {chartVisits.map((visit, index) => {
              const value = series.getValue(visit);
              if (!isMeasurement(value)) return null;
              const date = formatDate(visit.visitDate);
              return (
                <circle
                  key={`${visit.id}-${series.id}`}
                  cx={pointX(index)}
                  cy={pointY(value)}
                  r="5"
                  fill={series.color}
                  className="patient-vital-point"
                  tabIndex={0}
                  aria-label={`${date}, visit ${visit.visitNumber}, ${series.label}: ${formatValue(value)}`}
                >
                  <title>{`${date} · Visit #${visit.visitNumber} · ${series.label}: ${formatValue(value)}`}</title>
                </circle>
              );
            })}
          </g>
        ))}
        {tickIndices.map((index) => (
          <text key={index} x={pointX(index)} y={chartHeight - 22} textAnchor="middle" className="patient-vital-axis-label">
            {chartVisits[index]?.visitDate ? formatDate(chartVisits[index].visitDate) : "Date unavailable"}
          </text>
        ))}
      </svg>
      <p className="patient-vital-chart-note">Observed values only. No clinical reference range is displayed.</p>
      <div className="patient-vital-table-wrap">
        <table className="patient-vital-table" aria-label={`${metric.label} measurement history`}>
          <thead>
            <tr>
              <th scope="col">Visit date</th>
              <th scope="col">Visit ID</th>
              {metric.series.map((series) => <th scope="col" key={series.id}>{series.label}{metric.series.length > 1 ? ` (${metric.unit})` : ""}</th>)}
            </tr>
          </thead>
          <tbody>
            {[...chartVisits].reverse().map((visit) => (
              <tr key={visit.id}>
                <td>{formatDate(visit.visitDate)}</td>
                <td>#{visit.id}</td>
                {metric.series.map((series) => {
                  const value = series.getValue(visit);
                  return <td key={series.id}>{isMeasurement(value) ? formatValue(value) : "Not recorded"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PatientHistoryWorkspace({
  patient,
  visits,
  isLoadingVisits,
  visitError,
  followUpLoadError,
  followUpsByVisit,
  accessToken,
  initialVisitId,
  followUpDateInputs,
  followUpNoteInputs,
  savingFollowUpVisitId,
  followUpSaveMessages,
  formatDate,
  onBack,
  onRetryVisits,
  onFollowUpDateChange,
  onFollowUpNotesChange,
  onScheduleFollowUp,
}: Props) {
  const [activeTab, setActiveTab] = useState<HistoryTab>("visits");
  const [expandedVisitId, setExpandedVisitId] = useState<number | null>(initialVisitId ?? null);
  const [selectedVital, setSelectedVital] = useState<VitalMetricId>("blood-pressure");
  const orderedVisits = useMemo(() => [...visits].sort(visitSortDescending), [visits]);
  const latestVisitId = orderedVisits[0]?.id;
  const lastVisitDate = orderedVisits[0]?.visitDate;
  const availableMetrics = useMemo(() => vitalMetrics.filter((metric) =>
    metric.series.some((series) => visits.some((visit) => isMeasurement(series.getValue(visit)))),
  ), [visits]);
  const selectedMetric = availableMetrics.find((metric) => metric.id === selectedVital) ?? availableMetrics[0];

  function followUpDetails(visitId: number) {
    return [...(followUpsByVisit[visitId] ?? [])]
      .sort((left, right) => left.followUpDate.localeCompare(right.followUpDate));
  }

  function followUpLabel(visitId: number) {
    if (followUpLoadError) return "Follow-up status unavailable";
    const records = followUpDetails(visitId);
    const scheduled = records.find((item) => item.status === "SCHEDULED");
    if (scheduled) return `Follow-up ${formatDate(scheduled.followUpDate)}`;
    if (records.some((item) => item.status === "COMPLETED")) return "Follow-up completed";
    if (records.some((item) => item.status === "CANCELLED")) return "Follow-up cancelled";
    return "No follow-up scheduled";
  }

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const tabIds: HistoryTab[] = ["visits", "vitals", "reports"];
    const currentIndex = tabIds.indexOf(activeTab);
    const nextIndex = event.key === "ArrowRight"
      ? (currentIndex + 1) % tabIds.length
      : event.key === "ArrowLeft"
        ? (currentIndex - 1 + tabIds.length) % tabIds.length
        : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const next = tabIds[nextIndex];
    setActiveTab(next);
    document.getElementById(`patient-history-tab-${next}`)?.focus();
  }

  return (
    <section className="patient-history-panel" aria-labelledby="patient-history-title">
      <div className="patient-history-topline">
        <button type="button" className="records-back-button" onClick={onBack}>
          <span aria-hidden="true">←</span> Back to patient records
        </button>
        <p>CLINICAL HISTORY</p>
      </div>

      <header className="patient-history-profile">
        <span className="patient-avatar patient-avatar-large" aria-hidden="true">{patientInitials(patient.fullName)}</span>
        <div className="patient-history-identity">
          <h1 id="patient-history-title">{patient.fullName}</h1>
          <p>Patient ID <strong>#{patient.id}</strong></p>
        </div>
        <dl className="patient-profile-facts">
          <div><dt>Age</dt><dd>{patient.age ?? "Not recorded"}</dd></div>
          <div><dt>Gender</dt><dd>{patient.gender || "Not recorded"}</dd></div>
          <div><dt>Last visit</dt><dd>{isLoadingVisits ? "Loading" : visitError ? "Unavailable" : lastVisitDate ? formatDate(lastVisitDate) : "No visits recorded"}</dd></div>
          <div><dt>Accessible visits</dt><dd>{isLoadingVisits ? "Loading" : visitError ? "Unavailable" : visits.length}</dd></div>
        </dl>
        <div className="patient-allergy-status">
          <span className="patient-allergy-icon" aria-hidden="true">!</span>
          <span><strong>Allergy information</strong><small>Unavailable in the current history response</small></span>
        </div>
      </header>

      <div className="patient-history-tablist" role="tablist" aria-label="Patient history sections" onKeyDown={moveTab}>
        {([
          ["visits", "Visits"],
          ["vitals", "Vitals"],
          ["reports", "Reports"],
        ] as const).map(([id, label]) => (
          <button
            type="button"
            role="tab"
            id={`patient-history-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls="patient-history-content"
            tabIndex={activeTab === id ? 0 : -1}
            key={id}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="patient-history-content" role="tabpanel" aria-labelledby={`patient-history-tab-${activeTab}`} className="patient-history-content">
        {activeTab === "visits" && (
          <>
            <div className="patient-history-section-heading">
              <div><h2>Clinical timeline</h2><p>Most recent authorized visits first</p></div>
              {!isLoadingVisits && !visitError && <span>{visits.length} {visits.length === 1 ? "visit" : "visits"}</span>}
            </div>
            {isLoadingVisits ? (
              <div className="patient-history-state" role="status">Loading authorized visit history…</div>
            ) : visitError ? (
              <div className="patient-history-state patient-history-state-error" role="alert">
                <p>{visitError}</p>
                <button type="button" className="records-quiet-button" onClick={onRetryVisits}>Try again</button>
              </div>
            ) : orderedVisits.length === 0 ? (
              <div className="patient-history-state">No visit history is available for this patient.</div>
            ) : (
              <>
                {followUpLoadError && <div className="patient-history-state patient-history-state-warning" role="status">Visit history is available, but follow-up details could not be loaded: {followUpLoadError}</div>}
                <div className="patient-visit-list">
                  {orderedVisits.map((visit) => {
                    const expanded = expandedVisitId === visit.id;
                    const records = followUpDetails(visit.id);
                    const scheduledFollowUp = records.find((item) => item.status === "SCHEDULED");
                    const isLatest = visit.id === latestVisitId;
                    return (
                      <article
                        id={`visit-record-${visit.id}`}
                        className={`patient-visit-card${visit.id === initialVisitId ? " activity-target-card" : ""}`}
                        key={visit.id}
                      >
                        <span className="patient-timeline-marker" aria-hidden="true" />
                        <div className="patient-visit-summary">
                          <div className="patient-visit-main">
                            <p className="patient-visit-date">{formatDate(visit.visitDate)}</p>
                            <h3>Visit #{visit.visitNumber}</h3>
                            <p className="patient-visit-meta">Visit ID #{visit.id} <span>·</span> {visit.doctor || "Doctor not recorded"}</p>
                          </div>
                          <div className="patient-visit-statuses">
                            <span className={`follow-up-badge${followUpLoadError ? " is-unavailable" : ""}`}>{followUpLabel(visit.id)}</span>
                            <span className="patient-history-unavailable" title="Consultation status is not included in the existing patient history response">Consultation status unavailable</span>
                          </div>
                        </div>
                        <div className="patient-visit-highlights">
                          <div><span>Presenting complaints</span><strong>{visit.chiefComplaints?.trim() || "Not recorded"}</strong></div>
                          <div><span>Diagnosis</span><strong>{visit.diagnosis?.trim() || "Not recorded"}</strong></div>
                          <div><span>Follow-up</span><strong>{scheduledFollowUp ? formatDate(scheduledFollowUp.followUpDate) : followUpLoadError ? "Unavailable" : "—"}</strong></div>
                        </div>
                        <button
                          type="button"
                          className="patient-visit-details-toggle"
                          aria-expanded={expanded}
                          aria-controls={`patient-visit-details-${visit.id}`}
                          onClick={() => setExpandedVisitId(expanded ? null : visit.id)}
                        >
                          {expanded ? "Hide details" : "View details"}
                          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
                        </button>
                        {expanded && (
                          <div id={`patient-visit-details-${visit.id}`} className="patient-visit-details">
                            <dl className="clinical-detail-grid">
                              <div><dt>Presenting complaints</dt><dd>{visit.chiefComplaints?.trim() || "Not recorded"}</dd></div>
                              <div><dt>History of present illness</dt><dd>{visit.presentIllness?.trim() || "Not recorded"}</dd></div>
                              <div><dt>General examination</dt><dd>{visit.generalExamination?.trim() || "Not recorded"}</dd></div>
                              <div><dt>Heart examination</dt><dd>{visit.heartExamination?.trim() || "Not recorded"}</dd></div>
                              <div><dt>Lungs examination</dt><dd>{visit.lungsExamination?.trim() || "Not recorded"}</dd></div>
                              <div><dt>Abdomen examination</dt><dd>{visit.abdomenExamination?.trim() || "Not recorded"}</dd></div>
                              {visit.rectalExamination?.trim() && <div><dt>Rectal examination</dt><dd>{visit.rectalExamination}</dd></div>}
                              <div><dt>Diagnosis</dt><dd>{visit.diagnosis?.trim() || "Not recorded"}</dd></div>
                              <div><dt>Treatment plan</dt><dd>{visit.treatmentPlan?.trim() || "Not recorded"}</dd></div>
                              <div><dt>Follow-up assessment</dt><dd>{scheduledFollowUp?.followUpNotes || visit.followUpNotes || "No follow-up assessment notes saved."}</dd></div>
                            </dl>
                            <div className="patient-history-data-notice">
                              <span><strong>Patient-reported complaint:</strong> not included in the current patient history response.</span>
                              <span><strong>Consultation status, assessment, and doctor notes:</strong> not included in the current patient history response.</span>
                              <span><strong>Nursing intake and allergy details:</strong> not available through the visit-history endpoint.</span>
                            </div>
                            <div className="patient-visit-vitals">
                              {visit.bpSystolic != null || visit.bpDiastolic != null ? <span><small>Blood pressure</small><strong>{visit.bpSystolic ?? "—"}/{visit.bpDiastolic ?? "—"} mmHg</strong></span> : null}
                              {visit.pulseRate != null ? <span><small>Pulse</small><strong>{visit.pulseRate} bpm</strong></span> : null}
                              {visit.temperature != null ? <span><small>Temperature</small><strong>{visit.temperature} °F</strong></span> : null}
                              {visit.spo2 != null ? <span><small>Oxygen saturation</small><strong>{visit.spo2}%</strong></span> : null}
                              {visit.bpSystolic == null && visit.bpDiastolic == null && visit.pulseRate == null && visit.temperature == null && visit.spo2 == null && <span>No vitals recorded for this visit.</span>}
                            </div>
                            {scheduledFollowUp && (
                              <div className="follow-up-readonly-details">
                                <strong>Scheduled follow-up</strong>
                                <p>Date: {formatDate(scheduledFollowUp.followUpDate)}</p>
                                <p>Status: {scheduledFollowUp.status.toLowerCase()}</p>
                                {scheduledFollowUp.followUpNotes && <p>Notes: {scheduledFollowUp.followUpNotes}</p>}
                                <p>To reschedule, complete, or cancel this follow-up, open Follow-up Management.</p>
                              </div>
                            )}
                            {isLatest && !scheduledFollowUp && !followUpLoadError && (
                              <div className="follow-up-form">
                                <h4>Schedule next follow-up</h4>
                                <p className="follow-up-form-description">Earlier visits remain read-only.</p>
                                <label htmlFor={`follow-up-date-${visit.id}`}>Follow-up date</label>
                                <DatePicker
                                  id={`follow-up-date-${visit.id}`}
                                  label="Follow-up date"
                                  value={followUpDateInputs[visit.id] ?? ""}
                                  required
                                  minDate={localDateKey(new Date())}
                                  disabled={savingFollowUpVisitId === visit.id}
                                  onChange={(date) => onFollowUpDateChange(visit.id, date)}
                                />
                                <label htmlFor={`follow-up-notes-${visit.id}`}>Follow-up notes (optional)</label>
                                <textarea
                                  id={`follow-up-notes-${visit.id}`}
                                  rows={3}
                                  maxLength={2000}
                                  value={followUpNoteInputs[visit.id] ?? ""}
                                  onChange={(event) => onFollowUpNotesChange(visit.id, event.target.value)}
                                  placeholder="Enter advice or follow-up instructions"
                                  disabled={savingFollowUpVisitId === visit.id}
                                />
                                <button
                                  type="button"
                                  className="records-primary-button"
                                  onClick={() => onScheduleFollowUp(visit)}
                                  disabled={savingFollowUpVisitId === visit.id}
                                >
                                  {savingFollowUpVisitId === visit.id ? "Saving…" : "Schedule follow-up"}
                                </button>
                                {followUpSaveMessages[visit.id] && <p role="status" aria-live="polite">{followUpSaveMessages[visit.id]}</p>}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}

        {activeTab === "vitals" && (
          <>
            <div className="patient-history-section-heading">
              <div><h2>Historical vitals</h2><p>Recorded measurements across authorized visits</p></div>
              {availableMetrics.length > 0 && <span>{visits.length} {visits.length === 1 ? "visit" : "visits"}</span>}
            </div>
            {isLoadingVisits ? (
              <div className="patient-history-state" role="status">Loading historical measurements…</div>
            ) : visitError ? (
              <div className="patient-history-state patient-history-state-error" role="alert">
                <p>{visitError}</p>
                <button type="button" className="records-quiet-button" onClick={onRetryVisits}>Try again</button>
              </div>
            ) : availableMetrics.length === 0 ? (
              <div className="patient-history-state">No historical vital measurements are available for this patient.</div>
            ) : (
              <>
                <div className="patient-vital-controls" role="group" aria-label="Select vital measurement">
                  {availableMetrics.map((metric) => (
                    <button
                      type="button"
                      key={metric.id}
                      aria-pressed={selectedMetric?.id === metric.id}
                      onClick={() => setSelectedVital(metric.id)}
                    >
                      {metric.label}
                    </button>
                  ))}
                </div>
                <PatientVitalTrend
                  metric={selectedMetric}
                  visits={visits}
                  formatDate={formatDate}
                />
              </>
            )}
          </>
        )}

        {activeTab === "reports" && (
          <>
            <div className="patient-history-section-heading">
              <div><h2>Reports and clinical documents</h2><p>Existing consent-based delivery is available per visit</p></div>
            </div>
            {isLoadingVisits ? (
              <div className="patient-history-state" role="status">Loading visit-linked report options…</div>
            ) : visitError ? (
              <div className="patient-history-state patient-history-state-error" role="alert">
                <p>{visitError}</p>
                <button type="button" className="records-quiet-button" onClick={onRetryVisits}>Try again</button>
              </div>
            ) : orderedVisits.length === 0 ? (
              <div className="patient-history-state">No visit-linked clinical reports can be prepared because no visit history is available.</div>
            ) : (
              <>
                <div className="patient-history-state patient-history-state-info">
                  The current history API does not provide saved investigation results or attachments. You can use the existing consent-checked encrypted report workflow for an authorized visit.
                </div>
                <div className="patient-report-list">
                  {orderedVisits.map((visit) => (
                    <details className="patient-report-item" key={visit.id}>
                      <summary>
                        <span><strong>Visit #{visit.visitNumber}</strong><small>{formatDate(visit.visitDate)} · Visit ID #{visit.id}</small></span>
                        <span>Prepare encrypted report</span>
                      </summary>
                      <PatientClinicalReportEmail
                        patient={patient}
                        visit={{ ...visit, visitDate: visit.visitDate ?? "" }}
                        accessToken={accessToken}
                      />
                    </details>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export default PatientHistoryWorkspace;
