import { memo, useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL, FOLLOW_UP_API_URL, PATIENT_API_URL } from "../config/api";
import { authenticatedFetch } from "../auth/session";
import { isVisitClinicalHistory } from "./visitHistoryData";
import { notifyDashboardStatsChanged } from "../dashboardStatsCache";
import "./PatientRecords.css";
import "./PatientRecordsCalendar.css";
import PatientHistoryWorkspace, {
  type Patient,
  type PatientFollowUp,
  type PatientVisit,
} from "./PatientHistoryWorkspace";
import Pagination from "./common/Pagination";
import ColumnVisibilityManager from "./common/ColumnVisibilityManager";
import { useColumnVisibility, type TableColumn } from "./common/columnVisibility";

type PatientPageResponse = {
  content: Patient[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
};

type DoctorPatientMetrics = {
  accessiblePatients: number;
  upcomingFollowUps: number;
};

type PatientRecordsProps = {
  accessToken: string;
  doctorId: number;
  initialPatientId?: number;
  initialVisitId?: number;
};

const patientRecordColumns: TableColumn[] = [
  { id: "patient", label: "Patient", required: true },
  { id: "age", label: "Age" },
  { id: "gender", label: "Gender" },
  { id: "visitDate", label: "Registered visit" },
  { id: "doctor", label: "Doctor on record" },
  { id: "actions", label: "Actions", required: true },
];

const PatientRecordsSearch = memo(function PatientRecordsSearch({
  value,
  onChange,
  onSearch,
}: {
  value: string;
  onChange: (value: string) => void;
  onSearch: (value: string) => void;
}) {
  useEffect(() => {
    const timeout = window.setTimeout(() => onSearch(value), 350);
    return () => window.clearTimeout(timeout);
  }, [onSearch, value]);

  return (
    <label className="records-search">
      <span className="records-search-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
      </span>
      <input
        type="search"
        placeholder="Name, patient ID, mobile, email, doctor, or gender"
        aria-label="Search patients by name, patient ID, mobile number, email, doctor, or gender"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
});

function isNonNegativeCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNullableString(value: unknown) {
  return value === null || typeof value === "string";
}

function isNullableMeasurement(value: unknown) {
  return value === undefined || value === null
    || (typeof value === "number" && Number.isFinite(value));
}

function isPatient(value: unknown): value is Patient {
  if (!value || typeof value !== "object") return false;
  const patient = value as Partial<Patient>;
  return Number.isSafeInteger(patient.id) && (patient.id ?? 0) > 0
    && typeof patient.fullName === "string"
    && (patient.age === null || isNonNegativeCount(patient.age))
    && isNullableString(patient.gender)
    && isNullableString(patient.visitDate)
    && isNullableString(patient.phone)
    && (patient.email === undefined || isNullableString(patient.email))
    && isNullableString(patient.doctor);
}

function isPatientPageResponse(value: unknown): value is PatientPageResponse {
  if (!value || typeof value !== "object") return false;
  const page = value as Partial<PatientPageResponse>;
  return Array.isArray(page.content) && page.content.every(isPatient)
    && isNonNegativeCount(page.totalElements)
    && isNonNegativeCount(page.totalPages)
    && isNonNegativeCount(page.size) && page.size > 0
    && isNonNegativeCount(page.number)
    && typeof page.first === "boolean"
    && typeof page.last === "boolean";
}

function isPatientVisit(value: unknown): value is PatientVisit {
  if (!value || typeof value !== "object") return false;
  const visit = value as Partial<PatientVisit>;
  const textFields: (keyof PatientVisit)[] = [
    "followUpDate", "followUpNotes", "chiefComplaints", "presentIllness",
    "generalExamination", "heartExamination", "lungsExamination",
    "abdomenExamination", "rectalExamination", "doctor", "diagnosis",
    "treatmentPlan", "createdAt",
  ];
  const measurementFields: (keyof PatientVisit)[] = [
    "temperature", "pulseRate", "spo2", "bpSystolic", "bpDiastolic",
  ];
  return Number.isSafeInteger(visit.id) && (visit.id ?? 0) > 0
    && Number.isSafeInteger(visit.patientId) && (visit.patientId ?? 0) > 0
    && Number.isSafeInteger(visit.visitNumber) && (visit.visitNumber ?? 0) > 0
    && isNullableString(visit.visitDate)
    && textFields.every((field) => visit[field] === undefined || isNullableString(visit[field]))
    && measurementFields.every((field) => isNullableMeasurement(visit[field]))
    && (visit.clinicalHistory === undefined || isVisitClinicalHistory(visit.clinicalHistory, visit.id!));
}

function isPatientFollowUp(value: unknown): value is PatientFollowUp {
  if (!value || typeof value !== "object") return false;
  const followUp = value as Partial<PatientFollowUp>;
  return isNonNegativeCount(followUp.id) && followUp.id > 0
    && isNonNegativeCount(followUp.visitId) && followUp.visitId > 0
    && isNonNegativeCount(followUp.patientId) && followUp.patientId > 0
    && typeof followUp.followUpDate === "string"
    && typeof followUp.status === "string"
    && (followUp.followUpNotes === undefined || isNullableString(followUp.followUpNotes))
    && (followUp.createdAt === undefined || isNullableString(followUp.createdAt))
    && (followUp.completedAt === undefined || isNullableString(followUp.completedAt));
}

function formatPatientDate(date?: string | null) {
  if (!date) return "Not recorded";
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts) return date;
  const calendarDate = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(calendarDate.getTime())
    ? new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(calendarDate)
    : date;
}

function patientInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
}

function PatientRecords({
  accessToken,
  doctorId,
  initialPatientId,
  initialVisitId,
}: PatientRecordsProps) {
  const columns = useColumnVisibility("doctor", doctorId, "patient-records", patientRecordColumns);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedGender, setSelectedGender] = useState("All");
  const [isLoading, setIsLoading] = useState(true);
  const [retrySequence, setRetrySequence] = useState(0);
  const [metrics, setMetrics] = useState<DoctorPatientMetrics | null>(null);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState("");
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [exportError, setExportError] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<number | undefined>(initialVisitId);
  const [visits, setVisits] = useState<PatientVisit[]>([]);
  const [isLoadingVisits, setIsLoadingVisits] = useState(false);
  const [visitError, setVisitError] = useState("");
  const [followUpsByVisit, setFollowUpsByVisit] = useState<Record<number, PatientFollowUp[]>>({});
  const [followUpLoadError, setFollowUpLoadError] = useState("");
  const [followUpDateInputs, setFollowUpDateInputs] = useState<Record<number, string>>({});
  const [followUpNoteInputs, setFollowUpNoteInputs] = useState<Record<number, string>>({});
  const [savingFollowUpVisitId, setSavingFollowUpVisitId] = useState<number | null>(null);
  const [followUpSaveMessages, setFollowUpSaveMessages] = useState<Record<number, string>>({});

  const isExportInProgress = useRef(false);
  const requestSequence = useRef(0);
  const visitRequest = useRef<AbortController | null>(null);
  const historyPatientId = useRef<number | null>(null);
  const deepLinkHandledKey = useRef<string | null>(null);
  useEffect(() => () => visitRequest.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingMetrics(true);
    setMetricsError("");
    authenticatedFetch(`${API_BASE_URL}/api/dashboard/stats`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Unable to load patient summary metrics (HTTP ${response.status}).`);
        const value: unknown = await response.json();
        if (!value || typeof value !== "object") throw new Error("The server returned invalid patient summary metrics.");
        const stats = value as { totalPatients?: unknown; pendingFollowUps?: unknown };
        if (!isNonNegativeCount(stats.totalPatients) || !isNonNegativeCount(stats.pendingFollowUps)) {
          throw new Error("The server returned invalid patient summary metrics.");
        }
        if (!controller.signal.aborted) {
          setMetrics({
            accessiblePatients: stats.totalPatients,
            upcomingFollowUps: stats.pendingFollowUps,
          });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMetrics(null);
          setMetricsError(cause instanceof Error ? cause.message : "Unable to load patient summary metrics.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingMetrics(false);
      });
    return () => controller.abort();
  }, [accessToken, doctorId]);

  const loadPatientVisits = useCallback(async (patient: Patient) => {
    visitRequest.current?.abort();
    const controller = new AbortController();
    visitRequest.current = controller;
    const { signal } = controller;
    const headers = { Accept: "application/json", Authorization: `Bearer ${accessToken}` };
    setIsLoadingVisits(true);
    setVisitError("");
    setFollowUpLoadError("");
    setFollowUpsByVisit({});
    try {
      const response = await authenticatedFetch(`${PATIENT_API_URL}/${patient.id}/visits`, { headers, signal });
      if (!response.ok) throw new Error(`Unable to load visit history (HTTP ${response.status}).`);
      const loadedVisits: unknown = await response.json();
      if (!Array.isArray(loadedVisits) || !loadedVisits.every(isPatientVisit)) {
        throw new Error("The server returned an unexpected visit history.");
      }
      if (loadedVisits.some((visit) => visit.patientId !== patient.id)) {
        throw new Error("The server returned visit history for a different patient.");
      }
      if (signal.aborted) return;
      const sortedVisits = [...loadedVisits].sort((left, right) =>
        (right.visitDate ?? "").localeCompare(left.visitDate ?? "")
        || right.visitNumber - left.visitNumber
        || right.id - left.id);
      setVisits(sortedVisits);
      if (sortedVisits.length > 0) {
        try {
          const followUps = await authenticatedFetch(`${FOLLOW_UP_API_URL}/patients/${patient.id}/follow-ups`, { headers, signal });
          if (!followUps.ok) throw new Error(`Unable to load follow-ups (HTTP ${followUps.status}).`);
          const data: unknown = await followUps.json();
          if (!Array.isArray(data) || !data.every(isPatientFollowUp)) {
            throw new Error("The server returned an unexpected follow-up list.");
          }
          const visitIds = new Set(sortedVisits.map((visit) => visit.id));
          if (data.some((item) => item.patientId !== patient.id || !visitIds.has(item.visitId))) {
            throw new Error("The server returned follow-up information for a different patient visit.");
          }
          const grouped: Record<number, PatientFollowUp[]> = {};
          for (const item of data) (grouped[item.visitId] ??= []).push(item);
          if (!signal.aborted) setFollowUpsByVisit(grouped);
        } catch (cause) {
          if (!signal.aborted) {
            setFollowUpLoadError(cause instanceof Error ? cause.message : "Unable to load follow-up information.");
          }
        }
      }
    } catch (cause) {
      if (!signal.aborted) {
        setVisits([]);
        setVisitError(cause instanceof Error ? cause.message : "Unable to load visit history.");
      }
    } finally {
      if (!signal.aborted) setIsLoadingVisits(false);
    }
  }, [accessToken]);

  const viewPatientHistory = useCallback(async (patient: Patient, visitId?: number) => {
    historyPatientId.current = patient.id;
    setSelectedVisitId(visitId);
    setSelectedPatient(patient);
    setVisits([]);
    setFollowUpsByVisit({});
    setFollowUpDateInputs({});
    setFollowUpNoteInputs({});
    setFollowUpSaveMessages({});
    await loadPatientVisits(patient);
  }, [loadPatientVisits]);

  useEffect(() => {
    const controller = new AbortController();
    const sequence = ++requestSequence.current;

    async function loadPatients() {
      setIsLoading(true);
      setErrorMessage("");
      setPatients([]);
      setTotalPages(0);
      setTotalElements(0);

      try {
        let deepLinkedPatient: Patient | null = null;
        const deepLinkKey = `${initialPatientId ?? ""}:${initialVisitId ?? ""}`;
        if ((initialPatientId || initialVisitId) && deepLinkHandledKey.current !== deepLinkKey) {
          let patientId = initialPatientId;
          if (initialVisitId) {
            const visitResponse = await authenticatedFetch(
              `${PATIENT_API_URL.replace(/\/patients$/, "")}/visits/${initialVisitId}`,
              {
                headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
                signal: controller.signal,
              },
            );
            if (!visitResponse.ok) {
              throw new Error(visitResponse.status === 404
                ? "This visit no longer exists or is not accessible."
                : `Unable to open visit (HTTP ${visitResponse.status}).`);
            }
            const visit: unknown = await visitResponse.json();
            if (!isPatientVisit(visit) || visit.id !== initialVisitId) {
              throw new Error("The requested visit could not be verified.");
            }
            if (initialPatientId && visit.patientId !== initialPatientId) {
              throw new Error("The requested visit does not belong to the requested patient.");
            }
            patientId = visit.patientId;
          }
          if (!patientId) throw new Error("The requested patient could not be verified.");
          const patientResponse = await authenticatedFetch(`${PATIENT_API_URL}/${patientId}`, {
            headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          });
          if (!patientResponse.ok) {
            throw new Error(patientResponse.status === 404
              ? "This patient no longer exists or is not accessible."
              : `Unable to open patient (HTTP ${patientResponse.status}).`);
          }
          const patient: unknown = await patientResponse.json();
          if (!isPatient(patient) || patient.id !== patientId) {
            throw new Error("The requested patient could not be verified.");
          }
          if (sequence !== requestSequence.current) return;
          deepLinkedPatient = patient;
        }

        const params = new URLSearchParams({
          page: String(currentPage),
          size: String(pageSize),
        });
        if (searchTerm.trim()) params.set("search", searchTerm.trim());
        if (selectedGender !== "All") params.set("gender", selectedGender);

        const response = await authenticatedFetch(`${PATIENT_API_URL}/paged?${params.toString()}`, {
          method: "GET",
          headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Unable to load patients (HTTP ${response.status}).`);
        const value: unknown = await response.json();
        if (!isPatientPageResponse(value)) {
          throw new Error("The server returned an unexpected patient list.");
        }
        if (sequence !== requestSequence.current) return;
        setPatients(value.content);
        setTotalPages(value.totalPages);
        setTotalElements(value.totalElements);

        if (deepLinkedPatient) {
          deepLinkHandledKey.current = deepLinkKey;
          await viewPatientHistory(deepLinkedPatient, initialVisitId);
        }
      } catch (cause) {
        if (cause instanceof Error && cause.name === "AbortError") return;
        if (sequence === requestSequence.current) {
          setPatients([]);
          setTotalPages(0);
          setTotalElements(0);
          setErrorMessage(`${cause instanceof Error ? cause.message : "An unexpected error occurred."} Check your network connection and the healthcare server.`);
        }
      } finally {
        if (!controller.signal.aborted && sequence === requestSequence.current) setIsLoading(false);
      }
    }

    void loadPatients();
    return () => controller.abort();
  }, [
    accessToken,
    currentPage,
    pageSize,
    searchTerm,
    selectedGender,
    initialPatientId,
    initialVisitId,
    retrySequence,
    viewPatientHistory,
  ]);

  const handleSearch = useCallback((value: string) => {
    setSearchTerm(value.trim());
    setCurrentPage(0);
  }, []);

  function clearFilters() {
    setSearchInput("");
    setSearchTerm("");
    setSelectedGender("All");
    setCurrentPage(0);
  }

  async function saveVisitFollowUp(visit: PatientVisit) {
    const followUpDate = followUpDateInputs[visit.id] ?? "";
    const followUpNotes = (followUpNoteInputs[visit.id] ?? "").trim();
    if (!followUpDate) {
      setFollowUpSaveMessages((previous) => ({ ...previous, [visit.id]: "Please select a follow-up date." }));
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const selectedDate = new Date(`${followUpDate}T00:00:00`);
    if (selectedDate < today) {
      setFollowUpSaveMessages((previous) => ({ ...previous, [visit.id]: "Follow-up date cannot be in the past." }));
      return;
    }

    setSavingFollowUpVisitId(visit.id);
    setFollowUpSaveMessages((previous) => ({ ...previous, [visit.id]: "" }));
    try {
      const response = await authenticatedFetch(`${FOLLOW_UP_API_URL}/visits/${visit.id}/follow-ups`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ followUpDate, followUpNotes }),
      });
      if (!response.ok) {
        const responseText = await response.text();
        throw new Error(responseText || `Unable to save follow-up (HTTP ${response.status}).`);
      }

      setFollowUpSaveMessages((previous) => ({ ...previous, [visit.id]: "Follow-up scheduled successfully." }));
      notifyDashboardStatsChanged();
      setFollowUpDateInputs((previous) => ({ ...previous, [visit.id]: "" }));
      setFollowUpNoteInputs((previous) => ({ ...previous, [visit.id]: "" }));
      if (selectedPatient && historyPatientId.current === selectedPatient.id) {
        await loadPatientVisits(selectedPatient);
      }
    } catch (cause) {
      setFollowUpSaveMessages((previous) => ({
        ...previous,
        [visit.id]: cause instanceof Error ? cause.message : "Unable to save the follow-up.",
      }));
    } finally {
      setSavingFollowUpVisitId(null);
    }
  }

  async function exportToCsv() {
    if (isExportInProgress.current) return;
    isExportInProgress.current = true;
    setIsExportingCsv(true);
    setExportError("");
    try {
      const exportUrl = new URL(`${PATIENT_API_URL}/export.csv`);
      if (searchTerm.trim()) exportUrl.searchParams.set("search", searchTerm.trim());
      if (selectedGender !== "All") exportUrl.searchParams.set("gender", selectedGender);
      const response = await authenticatedFetch(exportUrl, {
        method: "GET",
        headers: { Accept: "text/csv", Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) throw new Error(`CSV export failed (HTTP ${response.status}).`);
      const blob = await response.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = "gbk-healthcare-patients.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (cause) {
      setExportError(cause instanceof Error && cause.message.startsWith("CSV export failed")
        ? cause.message
        : "Unable to export patient records. Please check your connection and try again.");
    } finally {
      isExportInProgress.current = false;
      setIsExportingCsv(false);
    }
  }

  function returnToDirectory() {
    visitRequest.current?.abort();
    historyPatientId.current = null;
    setIsLoadingVisits(false);
    setSelectedPatient(null);
    setVisits([]);
    setVisitError("");
    setFollowUpLoadError("");
    setFollowUpsByVisit({});
  }

  if (selectedPatient) {
    return (
      <section className="patient-records patient-records-history">
        <PatientHistoryWorkspace
          key={`${selectedPatient.id}:${selectedVisitId ?? ""}`}
          patient={selectedPatient}
          visits={visits}
          isLoadingVisits={isLoadingVisits}
          visitError={visitError}
          followUpLoadError={followUpLoadError}
          followUpsByVisit={followUpsByVisit}
          accessToken={accessToken}
          initialVisitId={selectedVisitId}
          followUpDateInputs={followUpDateInputs}
          followUpNoteInputs={followUpNoteInputs}
          savingFollowUpVisitId={savingFollowUpVisitId}
          followUpSaveMessages={followUpSaveMessages}
          formatDate={formatPatientDate}
          onBack={returnToDirectory}
          onRetryVisits={() => {
            if (selectedPatient) void loadPatientVisits(selectedPatient);
          }}
          onFollowUpDateChange={(visitId, date) => {
            setFollowUpDateInputs((previous) => ({ ...previous, [visitId]: date }));
            setFollowUpSaveMessages((previous) => ({ ...previous, [visitId]: "" }));
          }}
          onFollowUpNotesChange={(visitId, notes) =>
            setFollowUpNoteInputs((previous) => ({ ...previous, [visitId]: notes }))}
          onScheduleFollowUp={(visit) => void saveVisitFollowUp(visit)}
        />
      </section>
    );
  }

  const startRecord = totalElements === 0 ? 0 : currentPage * pageSize + 1;
  const endRecord = Math.min(currentPage * pageSize + patients.length, totalElements);
  const hasFilters = Boolean(searchInput.trim() || searchTerm || selectedGender !== "All");

  return (
    <section className="patient-records" aria-labelledby="patient-records-title">
      <header className="records-page-heading">
        <div>
          <p className="records-eyebrow">DOCTOR WORKSPACE</p>
          <h1 id="patient-records-title">Patient records</h1>
          <p>Search your authorized patient list and open a clinical history.</p>
        </div>
      </header>

      <section className="records-summary" aria-label="Patient records summary" aria-busy={isLoadingMetrics}>
        <article className="records-summary-card">
          <span className="records-summary-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.2a3.5 3.5 0 0 1 0 6.7M18 14a5.2 5.2 0 0 1 3.5 5" /></svg>
          </span>
          <span><small>Accessible patients</small><strong>{isLoadingMetrics ? "Loading" : metrics ? metrics.accessiblePatients.toLocaleString("en-IN") : "Unavailable"}</strong></span>
        </article>
        <article className="records-summary-card">
          <span className="records-summary-icon records-summary-icon-followup" aria-hidden="true">
            <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18M8 15h3M8 18h6" /></svg>
          </span>
          <span><small>Upcoming follow-ups</small><strong>{isLoadingMetrics ? "Loading" : metrics ? metrics.upcomingFollowUps.toLocaleString("en-IN") : "Unavailable"}</strong></span>
        </article>
      </section>
      {metricsError && <p className="records-inline-error" role="alert">{metricsError}</p>}

      <div className="records-toolbar" aria-label="Patient record search and actions">
        <PatientRecordsSearch
          value={searchInput}
          onChange={setSearchInput}
          onSearch={handleSearch}
        />
        <label className="records-filter">
          <span>Gender</span>
          <select
            aria-label="Filter patients by gender"
            value={selectedGender}
            onChange={(event) => {
              setSelectedGender(event.target.value);
              setCurrentPage(0);
            }}
          >
            <option value="All">All genders</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
        </label>
        {hasFilters && (
          <button type="button" className="records-quiet-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
        <div className="records-toolbar-actions">
          <ColumnVisibilityManager
            portal="doctor"
            columns={patientRecordColumns}
            isVisible={columns.isVisible}
            visibleCount={columns.visibleCount}
            onColumnVisibleChange={columns.setColumnVisible}
            onShowAll={columns.showAll}
            onReset={columns.resetToDefault}
          />
          <button
            type="button"
            className="records-primary-button"
            onClick={() => void exportToCsv()}
            disabled={isLoading || isExportingCsv}
            title={isExportingCsv ? "Exporting patient records" : "Export all server-matching authorized patient records"}
          >
            {isExportingCsv ? "Exporting…" : "Export CSV"}
          </button>
        </div>
      </div>

      {exportError && <p className="records-inline-error" role="alert">{exportError}</p>}
      {errorMessage && (
        <div className="records-error-panel" role="alert">
          <div><strong>Unable to load patient records</strong><p>{errorMessage}</p></div>
          <button type="button" className="records-quiet-button" onClick={() => setRetrySequence((value) => value + 1)}>Try again</button>
        </div>
      )}

      <div className="records-list-heading">
        <h2>Accessible patient list</h2>
        <p aria-live="polite" aria-busy={isLoading}>
          {isLoading ? "Loading patient records…" : errorMessage ? "Results unavailable" : `Showing ${startRecord}–${endRecord} of ${totalElements.toLocaleString("en-IN")} matching patients`}
          {isLoading && patients.length > 0 && <span className="records-loading-indicator" role="status">Updating…</span>}
        </p>
      </div>

      <div className="table-wrapper" aria-busy={isLoading}>
        <table className="records-table" aria-label="Authorized patient records">
          <thead>
            <tr>
              {columns.isVisible("patient") && <th scope="col">Patient</th>}
              {columns.isVisible("age") && <th scope="col">Age</th>}
              {columns.isVisible("gender") && <th scope="col">Gender</th>}
              {columns.isVisible("visitDate") && <th scope="col">Registered visit</th>}
              {columns.isVisible("doctor") && <th scope="col">Doctor on record</th>}
              {columns.isVisible("actions") && <th scope="col">History</th>}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={columns.visibleCount} className="empty-records" role="status">Loading authorized patient records…</td></tr>
            ) : errorMessage ? (
              <tr><td colSpan={columns.visibleCount} className="empty-records">Use Try again to reload the patient list.</td></tr>
            ) : patients.length > 0 ? patients.map((patient) => (
              <tr id={`patient-record-${patient.id}`} key={patient.id}>
                {columns.isVisible("patient") && (
                  <td data-label="Patient">
                    <div className="records-patient-identity">
                      <span className="patient-avatar" aria-hidden="true">{patientInitials(patient.fullName)}</span>
                      <span><strong>{patient.fullName}</strong><small>Patient ID #{patient.id}</small></span>
                    </div>
                  </td>
                )}
                {columns.isVisible("age") && <td data-label="Age">{patient.age ?? "—"}</td>}
                {columns.isVisible("gender") && <td data-label="Gender">{patient.gender || "—"}</td>}
                {columns.isVisible("visitDate") && <td data-label="Registered visit">{formatPatientDate(patient.visitDate)}</td>}
                {columns.isVisible("doctor") && <td data-label="Doctor on record">{patient.doctor || "—"}</td>}
                {columns.isVisible("actions") && (
                  <td data-label="History">
                    <button
                      type="button"
                      className="records-history-button"
                      aria-label={`View history for ${patient.fullName}, patient ID ${patient.id}`}
                      onClick={() => void viewPatientHistory(patient)}
                    >
                      View History
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M10 5l5 5-5 5" /></svg>
                    </button>
                  </td>
                )}
              </tr>
            )) : (
              <tr>
                <td colSpan={columns.visibleCount} className="empty-records">
                  <strong>{hasFilters ? "No matching patient records" : "No patient records yet"}</strong>
                  <span>{hasFilters ? "Try a different search or clear the current filters." : "Authorized patient records will appear here when available."}</span>
                  {hasFilters && <button type="button" className="records-quiet-button" onClick={clearFilters}>Clear filters</button>}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={currentPage}
        pageSize={pageSize}
        totalPages={totalPages}
        totalElements={totalElements}
        isLoading={isLoading || Boolean(errorMessage)}
        pageSizeId="patient-page-size"
        ariaLabel="Patient records pagination"
        totalLabel="matching patients"
        pageSizes={[10, 20, 50]}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
      />
    </section>
  );
}

export default PatientRecords;
