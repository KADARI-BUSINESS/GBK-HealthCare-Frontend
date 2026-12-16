import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getReceptionPatientDirectory, type ReceptionDirectoryPage, type ReceptionDirectoryPatient } from "../../api/reception";
import { defaultReceptionDirectoryQuery, receptionDirectoryFields, type ReceptionDirectorySort } from "../../api/receptionDirectoryQuery";
import Pagination from "../common/Pagination";

const fieldNames = Object.entries(receptionDirectoryFields) as [ReceptionDirectorySort, string][];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const pageSizes = [10, 20, 50];

type Props = {
  checkInRevision?: number;
  onCheckIn: (patient: ReceptionDirectoryPatient, trigger: HTMLButtonElement) => void;
};

function registeredDate(value: string | null) {
  if (!value) return "Unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : <time dateTime={value}>{dateFormat.format(date)}</time>;
}

export default function ReceptionPatientDirectory({ onCheckIn, checkInRevision = 0 }: Props) {
  const pageSizeId = useId();
  const statusLine = useRef<HTMLParagraphElement>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(defaultReceptionDirectoryQuery);
  const [localRevision, setRevision] = useState(0);
  const revision = localRevision + checkInRevision;
  const [result, setResult] = useState<
    | { filters: typeof filters; revision: number; data: ReceptionDirectoryPage }
    | { filters: typeof filters; revision: number; error: string }
    | null
  >(null);
  const current = result?.filters === filters && result.revision === revision ? result : null;
  const data = current && "data" in current ? current.data : null;
  const registeredTotal = data?.totalRegistered ?? null;

  useEffect(() => {
    const controller = new AbortController();
    void getReceptionPatientDirectory(filters, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ filters, revision, data });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setResult({ filters, revision, error: cause instanceof Error ? cause.message : "Could not load the patient directory." });
      }
    });
    return () => controller.abort();
  }, [filters, revision]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters((existing) => ({ ...existing, query: search.trim(), page: 0 }));
  }

  return (
    <div className="reception-directory-view">
      <header className="reception-command-header reception-directory-heading">
        <p>Find a registered patient and start check-in.</p>
        <p className="reception-directory-total">
          <span>Registered patients</span>
          <strong className="reception-directory-total-value">
            {registeredTotal !== null ? registeredTotal.toLocaleString("en-IN") : current && "error" in current ? "Unavailable" : "Loading…"}
          </strong>
        </p>
      </header>
      <section className="reception-panel reception-directory-panel" aria-label="Registered patient records" aria-busy={!current}>
        <div className="reception-directory-toolbar">
          <form className="reception-search reception-directory-search" onSubmit={submitSearch}>
            <label htmlFor="reception-directory-search">Search patients</label>
            <div>
              <input type="search" id="reception-directory-search" value={search} onChange={(event) => setSearch(event.target.value)}
                maxLength={120} placeholder="Patient ID, name or mobile number" />
              <button type="submit">Search</button>
            </div>
          </form>
          <div className="reception-directory-sort">
            <label htmlFor="reception-directory-sort">Sort by</label>
            <select id="reception-directory-sort" value={filters.sort} onChange={(event) => {
                const sort = event.target.value as ReceptionDirectorySort;
                setFilters((existing) => ({ ...existing, sort, page: 0 }));
              }}>
              {fieldNames.map(([field, label]) => <option key={field} value={field}>{label}</option>)}
            </select>
            <label htmlFor="reception-directory-direction">Direction</label>
            <select id="reception-directory-direction" value={filters.direction} onChange={(event) => {
                const direction = event.target.value === "asc" ? "asc" : "desc";
                setFilters((existing) => ({ ...existing, direction, page: 0 }));
              }}>
              <option value="asc">Ascending</option><option value="desc">Descending</option>
            </select>
          </div>
        </div>
        <p ref={statusLine} tabIndex={-1} className="reception-search-note reception-directory-match-count" role="status">
          {!current ? "Loading patients…" : data ? `${data.totalElements.toLocaleString("en-IN")} matching ${data.totalElements === 1 ? "patient" : "patients"}` : ""}
        </p>
        {current && "error" in current && <div className="reception-directory-error">
          <p className="reception-search-error" role="alert">{current.error}</p>
          <button type="button" className="reception-secondary-button" onClick={() => setRevision((value) => value + 1)}>Retry</button>
        </div>}
        {data && (data.records.length ? (
          <table className="reception-recent-table reception-directory-table" aria-label="Patient directory">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" aria-sort={["patientId", "fullName"].includes(filters.sort) ? filters.direction === "asc" ? "ascending" : "descending" : undefined}>Patient</th>
              <th scope="col" aria-sort={["age", "gender"].includes(filters.sort) ? filters.direction === "asc" ? "ascending" : "descending" : undefined}>Age / gender</th>
              <th scope="col" aria-sort={filters.sort === "mobileNumber" ? filters.direction === "asc" ? "ascending" : "descending" : undefined}>Mobile</th>
              <th scope="col" aria-sort={filters.sort === "registeredVisitDate" ? filters.direction === "asc" ? "ascending" : "descending" : undefined}>Registered</th>
              <th scope="col">Action</th>
            </tr></thead>
            <tbody role="rowgroup">{data.records.map((patient) => <tr key={patient.patientId} role="row">
              <th scope="row" role="rowheader" className="reception-directory-patient">
                <span className="reception-recent-mobile-label" aria-hidden="true">Patient</span>
                <strong>{patient.fullName}</strong>
                <small>Patient ID {patient.patientId}</small>
              </th>
              <td role="cell" className="reception-directory-demographic">
                <span className="reception-recent-mobile-label" aria-hidden="true">Age / gender</span>
                {patient.age ?? "Unavailable"}{patient.age !== null ? " years" : ""}<span aria-hidden="true"> · </span>{patient.gender || "Unavailable"}
              </td>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Mobile</span>{patient.mobileNumber || "Unavailable"}</td>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Registered</span>{registeredDate(patient.registeredVisitDate)}</td>
              <td role="cell" className="reception-directory-actions"><button type="button" className="reception-primary-button"
                aria-label={`Check in ${patient.fullName}, patient ID ${patient.patientId}`}
                onClick={(event) => onCheckIn(patient, event.currentTarget)}>Check in</button></td>
            </tr>)}</tbody>
          </table>
        ) : <p className="reception-empty">{data.totalElements ? "No patients on this page. Choose an earlier page." : "No patients match your search."}</p>)}
        {data && <Pagination page={data.page} pageSize={filters.size} pageSizes={pageSizes} totalPages={data.totalPages}
          totalElements={data.totalElements} isLoading={false} pageSizeId={pageSizeId} ariaLabel="Patient directory pages"
          totalLabel={data.totalElements === 1 ? "matching patient" : "matching patients"} onPageChange={(page) => {
            if (page !== filters.page) statusLine.current?.focus();
            setFilters((existing) => existing.page === page ? existing : { ...existing, page });
          }}
          onPageSizeChange={(size) => {
            statusLine.current?.focus();
            setFilters((existing) => ({ ...existing, size, page: 0 }));
          }} />}
      </section>
    </div>
  );
}
