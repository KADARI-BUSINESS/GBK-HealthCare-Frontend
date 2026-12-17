import { useMemo, useState, type KeyboardEvent } from "react";
import { clinicCalendarDate } from "./common/clinicCalendarDate";
import { compareVisitsNewestFirst, selectedHistoryVisit, matchesHistoryVisit, prioritizeFollowUps, blocksNewFollowUp, readableHistoryStatus } from "./patientHistoryNavigation";
import "./PatientHistoryRefinement.css";
import FollowUpDatePresets from "./FollowUpDatePresets";
import { effectiveFollowUpStatus, validateRescheduleDate } from "./followUpSchedule";
import DatePicker from "./common/DatePicker";
import PatientClinicalReportEmail from "./PatientClinicalReportEmail";
import VisitClinicalHistory from "./VisitClinicalHistory";
import { recordedVisitVitals, type VisitClinicalHistory as ClinicalHistory } from "./visitHistoryData";

const EMAIL_CLINICAL_REPORTS_ENABLED = false;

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
  consultationRestricted?: boolean;
  clinicalHistory?: ClinicalHistory;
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
  checkedInVisitId?: number | null;
};

type VisitSection = "summary" | "nursing" | "orders" | "followups";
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
      { id: "systolic", label: "Systolic", color: "#7047D7", getValue: (visit) => recordedVisitVitals(visit).systolic },
      { id: "diastolic", label: "Diastolic", color: "#1C7F8C", getValue: (visit) => recordedVisitVitals(visit).diastolic },
    ],
  },
  {
    id: "pulse",
    label: "Pulse",
    unit: "bpm",
    series: [{ id: "pulse", label: "Pulse", color: "#7047D7", getValue: (visit) => recordedVisitVitals(visit).pulse }],
  },
  {
    id: "temperature",
    label: "Temperature",
    unit: "°F",
    series: [{ id: "temperature", label: "Temperature", color: "#7047D7", getValue: (visit) => recordedVisitVitals(visit).temperature }],
  },
  {
    id: "oxygen",
    label: "Oxygen saturation",
    unit: "%",
    series: [{ id: "oxygen", label: "SpO₂", color: "#7047D7", getValue: (visit) => recordedVisitVitals(visit).oxygen }],
  },
];

function isMeasurement(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function patientInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
}

function visitSortAscending(left: PatientVisit, right: PatientVisit) {
  return -compareVisitsNewestFirst(left, right);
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
  const [requestedVisitId, setRequestedVisitId] = useState<number | null>(initialVisitId ?? null);
  const [visitSection, setVisitSection] = useState<VisitSection>("summary");
  const [visitSearch, setVisitSearch] = useState("");
  const [selectedVital, setSelectedVital] = useState<VitalMetricId>("blood-pressure");
  const orderedVisits = useMemo(() => [...visits].sort(compareVisitsNewestFirst), [visits]);
  const latestVisitId = orderedVisits[0]?.id;
  const lastVisitDate = orderedVisits[0]?.visitDate;
  const availableMetrics = useMemo(() => vitalMetrics.filter((metric) =>
    metric.series.some((series) => visits.some((visit) => isMeasurement(series.getValue(visit)))),
  ), [visits]);
  const selectedMetric = availableMetrics.find((metric) => metric.id === selectedVital) ?? availableMetrics[0];

  const selectedVisit = selectedHistoryVisit(orderedVisits, requestedVisitId);
  const filteredVisits = orderedVisits.filter(visit => matchesHistoryVisit(visit, visitSearch, formatDate(visit.visitDate)));
  const records = prioritizeFollowUps(selectedVisit ? followUpsByVisit[selectedVisit.id] ?? [] : []);
  const consultationStatus = selectedVisit?.clinicalHistory?.consultationStatus;
  const canSchedule = !selectedVisit?.consultationRestricted && selectedVisit?.id === latestVisitId && (!consultationStatus || consultationStatus === "SIGNED") && !followUpLoadError && !blocksNewFollowUp(records);

  function chooseVisit(id: number) {
    setRequestedVisitId(id);
    setVisitSection("summary");
  }

  function followUpLabel(visitId: number) {
    if (followUpLoadError) return "Follow-up unavailable";
    const record = prioritizeFollowUps(followUpsByVisit[visitId] ?? [])[0];
    if (!record) return "No follow-up scheduled";
    const status = effectiveFollowUpStatus(record);
    return status === "SCHEDULED" ? `Follow-up ${formatDate(record.followUpDate)}`
      : `Follow-up ${readableHistoryStatus(status).toLowerCase()}`;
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
    <section className="patient-history-panel patient-history-refined" aria-labelledby="patient-history-title">
      <div className="patient-history-topline">
        <button type="button" className="records-back-button" onClick={onBack} disabled={savingFollowUpVisitId !== null}>
          <span aria-hidden="true">←</span> Back to patient records
        </button>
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
                <div className="history-record-layout">
                  <aside className="history-visit-selector" aria-label="Visit timeline">
                    <label className="history-visit-search">Find a visit<input type="search" value={visitSearch} onChange={event => setVisitSearch(event.target.value)} placeholder="Visit ID, date or diagnosis" /></label>
                    <p className="history-list-count">{filteredVisits.length} of {orderedVisits.length} visits</p>
                    <div className="history-visit-options">
                      {filteredVisits.length === 0 && <p className="history-list-empty">No visits match your search.</p>}
                      {filteredVisits.map(visit => (
                        <button type="button" key={visit.id} className="history-visit-option" aria-current={selectedVisit?.id === visit.id ? "true" : undefined} onClick={() => chooseVisit(visit.id)}>
                          <span className="history-visit-option-top"><strong>Visit #{visit.visitNumber}</strong><span>{formatDate(visit.visitDate)}</span></span>
                          <small>ID #{visit.id} · {visit.consultationRestricted ? "Clinical details restricted" : visit.clinicalHistory?.consultationStatus ? readableHistoryStatus(visit.clinicalHistory.consultationStatus) : "Status not recorded"}</small>
                          <span className="history-option-diagnosis">{visit.consultationRestricted ? "Awaiting consultation signing" : visit.diagnosis?.trim() || "Diagnosis not recorded"}</span>
                          <span className="history-option-followup">{followUpLabel(visit.id)}</span>
                        </button>
                      ))}
                    </div>
                  </aside>
                  {selectedVisit ? (
                    <article className="history-selected-record" aria-label={`Visit ${selectedVisit.visitNumber} details`}>
                      <header className="history-selected-header">
                        <div><h3>Visit #{selectedVisit.visitNumber} <span>· {formatDate(selectedVisit.visitDate)}</span></h3><p>Visit ID #{selectedVisit.id} · {selectedVisit.doctor || "Doctor not recorded"}</p></div>
                        <div className="history-selected-badges">
                          <span className="history-status" data-tone={selectedVisit.clinicalHistory?.consultationStatus === "SIGNED" ? "success" : "neutral"}>{selectedVisit.consultationRestricted ? "Clinical details restricted" : selectedVisit.clinicalHistory?.consultationStatus ? `Consultation: ${readableHistoryStatus(selectedVisit.clinicalHistory.consultationStatus)}` : "Consultation status not recorded"}</span>
                          <span className="history-status" data-tone={selectedVisit.clinicalHistory?.checkoutStatus === "COMPLETE" ? "success" : "neutral"}>{selectedVisit.clinicalHistory?.checkoutStatus ? `Checkout: ${readableHistoryStatus(selectedVisit.clinicalHistory.checkoutStatus)}` : "Checkout status not recorded"}</span>
                        </div>
                      </header>
                      <nav className="history-detail-nav" aria-label="Selected visit sections">
                        {([["summary", "Summary"], ["nursing", "Vitals & nursing"], ["orders", "Medicines & tests"], ["followups", "Follow-ups"]] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={visitSection === id} onClick={() => setVisitSection(id)}>{label}</button>)}
                      </nav>
                      <div className="history-selected-body" key={selectedVisit.id}>
                        {!filteredVisits.some(visit => visit.id === selectedVisit.id) && <p className="schedule-selection-notice" role="status">Currently viewing Visit #{selectedVisit.visitNumber}, outside the search results. Select a matching visit to change records.</p>}
                        {selectedVisit.consultationRestricted && <p className="schedule-selection-notice" role="status">Another doctor is preparing this consultation. Clinical findings are available after signing, subject to your access permissions.</p>}
                        {visitSection === "summary" && <>
                          <div className="history-allergy-note" role="note"><strong>Allergies · this visit</strong><p>{selectedVisit.clinicalHistory?.nursingIntake?.allergies?.trim() || (selectedVisit.clinicalHistory?.nursingIntake ? "Not recorded" : "No signed nursing allergy information available")}</p></div>
                          {!selectedVisit.consultationRestricted && <><dl className="clinical-detail-grid history-summary-grid">
                            <div><dt>Presenting complaints</dt><dd>{selectedVisit.chiefComplaints?.trim() || "Not recorded"}</dd></div>
                            <div><dt>General examination</dt><dd>{selectedVisit.generalExamination?.trim() || "Not recorded"}</dd></div>
                            <div><dt>Diagnosis</dt><dd>{selectedVisit.diagnosis?.trim() || "Not recorded"}</dd></div>
                            <div><dt>Treatment plan</dt><dd>{selectedVisit.treatmentPlan?.trim() || "Not recorded"}</dd></div>
                          </dl>
                          <details className="history-additional-details"><summary>Additional clinical details</summary><dl className="clinical-detail-grid">
                            <div><dt>History of present illness</dt><dd>{selectedVisit.presentIllness?.trim() || "Not recorded"}</dd></div>
                            <div><dt>Heart examination</dt><dd>{selectedVisit.heartExamination?.trim() || "Not recorded"}</dd></div>
                            <div><dt>Lungs examination</dt><dd>{selectedVisit.lungsExamination?.trim() || "Not recorded"}</dd></div>
                            <div><dt>Abdomen examination</dt><dd>{selectedVisit.abdomenExamination?.trim() || "Not recorded"}</dd></div>
                            {selectedVisit.rectalExamination?.trim() && <div><dt>Rectal examination</dt><dd>{selectedVisit.rectalExamination}</dd></div>}
                            <div><dt>Recorded visit follow-up notes</dt><dd>{selectedVisit.followUpNotes || "Not recorded"}</dd></div>
                            {selectedVisit.followUpDate && <div><dt>Recorded visit follow-up date</dt><dd>{formatDate(selectedVisit.followUpDate)}</dd></div>}
                          </dl></details></>}
                          <button className="history-followup-link" type="button" onClick={() => setVisitSection("followups")}><span>{followUpLabel(selectedVisit.id)}</span><span>View follow-ups →</span></button>
                        </>}
                        {visitSection === "nursing" && <VisitClinicalHistory visit={selectedVisit} section="nursing" />}
                        {visitSection === "orders" && !selectedVisit.consultationRestricted && <VisitClinicalHistory visit={selectedVisit} section="orders" />}
                        {visitSection === "followups" && <div className="history-followup-content">
                          {followUpLoadError ? <p role="alert">Follow-up details unavailable. <button className="records-quiet-button" onClick={onRetryVisits} type="button">Try again</button></p> : <>
                            {records.length === 0 && <p className="history-list-empty">No follow-up scheduled for this visit.</p>}
                            {records.map(record => <div className="history-followup-record" key={record.id}>
                              <div><strong>{formatDate(record.followUpDate)}</strong><small>Follow-up #{record.id}</small></div>
                              <span className="history-status" data-tone={record.status === "COMPLETED" ? "success" : "neutral"}>{readableHistoryStatus(effectiveFollowUpStatus(record))}</span>
                              {record.checkedInVisitId != null && <small className="schedule-id">Linked visit #{record.checkedInVisitId}</small>}
                              {record.followUpNotes && <p>{record.followUpNotes}</p>}
                            </div>)}
                            {records.length > 0 && <p className="history-list-empty">Manage existing appointments in Follow-ups.</p>}
                            {canSchedule && <div className="follow-up-form">
                              <h4>Schedule next follow-up</h4>
                              <label htmlFor={`follow-up-date-${selectedVisit.id}`}>Follow-up date</label>
                              <FollowUpDatePresets today={clinicCalendarDate()} value={followUpDateInputs[selectedVisit.id] ?? ""} onChange={date => onFollowUpDateChange(selectedVisit.id, date)} disabled={savingFollowUpVisitId !== null} />
                              <DatePicker id={`follow-up-date-${selectedVisit.id}`} label="Follow-up date" value={followUpDateInputs[selectedVisit.id] ?? ""} required minDate={clinicCalendarDate()} disabled={savingFollowUpVisitId !== null} onChange={date => onFollowUpDateChange(selectedVisit.id, date)} />
                              <label htmlFor={`follow-up-notes-${selectedVisit.id}`}>Follow-up notes (optional)</label>
                              <textarea id={`follow-up-notes-${selectedVisit.id}`} rows={3} maxLength={2000} value={followUpNoteInputs[selectedVisit.id] ?? ""} onChange={event => onFollowUpNotesChange(selectedVisit.id, event.target.value)} placeholder="Instructions for the next visit" disabled={savingFollowUpVisitId !== null} />
                              <button type="button" className="records-primary-button" onClick={() => onScheduleFollowUp(selectedVisit)} disabled={savingFollowUpVisitId !== null || !validateRescheduleDate(followUpDateInputs[selectedVisit.id] ?? "", clinicCalendarDate())}>{savingFollowUpVisitId === selectedVisit.id ? "Saving…" : "Schedule follow-up"}</button>
                            </div>}
                            {selectedVisit.id !== latestVisitId && <p className="history-list-empty">Earlier visits remain read-only.</p>}
                            {selectedVisit.id === latestVisitId && consultationStatus && consultationStatus !== "SIGNED" && <p className="history-list-empty">Complete and sign the consultation before scheduling the next follow-up.</p>}
                            {followUpSaveMessages[selectedVisit.id] && <p className="history-followup-feedback" role="status" aria-live="polite">{followUpSaveMessages[selectedVisit.id]}</p>}
                          </>}
                        </div>}
                      </div>
                    </article>
                  ) : <div className="patient-history-state" role="status">The requested visit is not available in this history. Select another authorized visit from the timeline.</div>}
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

        {activeTab === "reports" && !EMAIL_CLINICAL_REPORTS_ENABLED && (
          <div className="patient-history-state patient-history-state-info">
            Clinical report delivery is temporarily unavailable.
          </div>
        )}

        {activeTab === "reports" && EMAIL_CLINICAL_REPORTS_ENABLED && (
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
                        <span>{visit.consultationRestricted ? "Report unavailable until signing" : "Prepare encrypted report"}</span>
                      </summary>
                      {visit.consultationRestricted ? <p className="schedule-selection-notice" role="status">Clinical report unavailable until the consultation is signed.</p> : <PatientClinicalReportEmail
                        patient={patient}
                        visit={{ ...visit, visitDate: visit.visitDate ?? "" }}
                        accessToken={accessToken}
                      />}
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
