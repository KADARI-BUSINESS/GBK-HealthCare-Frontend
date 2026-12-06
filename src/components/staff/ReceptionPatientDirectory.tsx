import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { getReceptionPatientDirectory, type ReceptionDirectoryPage, type ReceptionDirectoryPatient } from "../../api/reception";
import { defaultReceptionDirectoryQuery, receptionDirectoryFields, type ReceptionDirectorySort } from "../../api/receptionDirectoryQuery";
import Pagination from "../common/Pagination";

const fieldNames = Object.entries(receptionDirectoryFields) as [ReceptionDirectorySort, string][];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const pageSizes = [10, 20, 50];

type Props = {
  onCheckIn: (patient: ReceptionDirectoryPatient, trigger: HTMLButtonElement) => void;
};

function registeredDate(value: string | null) {
  if (!value) return "Unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : <time dateTime={value}>{dateFormat.format(date)}</time>;
}

export default function ReceptionPatientDirectory({ onCheckIn }: Props) {
  const pageSizeId = useId();
  const statusLine = useRef<HTMLParagraphElement>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(defaultReceptionDirectoryQuery);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<
    | { filters: typeof filters; revision: number; data: ReceptionDirectoryPage }
    | { filters: typeof filters; revision: number; error: string }
    | null
  >(null);
  const current = result?.filters === filters && result.revision === revision ? result : null;
  const data = current && "data" in current ? current.data : null;
  const registeredTotal = result && "data" in result ? result.data.totalRegistered : null;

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
    <>
      <header className="reception-command-header">
        <div><h1 id="reception-directory-page-title">Patient Directory</h1><p>Find registered patients and open their check-in.</p></div>
        {registeredTotal !== null && <p className="reception-directory-total"><strong>{registeredTotal.toLocaleString("en-IN")}</strong> registered patients</p>}
      </header>
      <section className="reception-panel" aria-label="Registered patient records">
        <div className="reception-directory-toolbar">
          <form className="reception-search reception-directory-search" onSubmit={submitSearch}>
            <label htmlFor="reception-directory-search">Search patients</label>
            <div>
              <input type="search" id="reception-directory-search" value={search} onChange={(event) => setSearch(event.target.value)}
                maxLength={120} placeholder="Patient ID, name or mobile number" />
              <button type="submit">Search</button>
            </div>
          </form>
          <div className="reception-follow-up-filters reception-directory-sort">
            <label>Sort by
              <select value={filters.sort} onChange={(event) => {
                const sort = event.target.value as ReceptionDirectorySort;
                setFilters((existing) => ({ ...existing, sort, page: 0 }));
              }}>
                {fieldNames.map(([field, label]) => <option key={field} value={field}>{label}</option>)}
              </select>
            </label>
            <label>Direction
              <select value={filters.direction} onChange={(event) => {
                const direction = event.target.value === "asc" ? "asc" : "desc";
                setFilters((existing) => ({ ...existing, direction, page: 0 }));
              }}>
                <option value="asc">Ascending</option><option value="desc">Descending</option>
              </select>
            </label>
          </div>
        </div>
        <p ref={statusLine} tabIndex={-1} className="reception-search-note" role="status">
          {!current ? "Loading patients…" : data ? `${data.totalElements.toLocaleString("en-IN")} matching ${data.totalElements === 1 ? "patient" : "patients"}` : ""}
        </p>
        {current && "error" in current && <div className="reception-directory-error">
          <p className="reception-search-error" role="alert">{current.error}</p>
          <button type="button" className="reception-secondary-button" onClick={() => setRevision((value) => value + 1)}>Retry</button>
        </div>}
        {data && (data.records.length ? (
          <table className="reception-recent-table reception-directory-table" aria-label="Patient directory" role="table">
            <thead role="rowgroup"><tr role="row">
              {fieldNames.map(([field, label]) => <th key={field} role="columnheader" scope="col"
                aria-sort={filters.sort === field ? filters.direction === "asc" ? "ascending" : "descending" : undefined}>{label}</th>)}
              <th role="columnheader" scope="col">Actions</th>
            </tr></thead>
            <tbody role="rowgroup">{data.records.map((patient) => <tr key={patient.patientId} role="row">
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Patient ID</span>{patient.patientId}</td>
              <th scope="row" role="rowheader"><span className="reception-recent-mobile-label" aria-hidden="true">Name</span>{patient.fullName}</th>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Age</span>{patient.age ?? "Unavailable"}</td>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Gender</span>{patient.gender || "Unavailable"}</td>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Mobile number</span>{patient.mobileNumber || "Unavailable"}</td>
              <td role="cell"><span className="reception-recent-mobile-label" aria-hidden="true">Registered date</span>{registeredDate(patient.registeredVisitDate)}</td>
              <td role="cell" className="reception-directory-actions"><button type="button" className="reception-secondary-button"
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
    </>
  );
}
