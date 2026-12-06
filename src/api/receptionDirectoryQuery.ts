export const receptionDirectoryFields = {
  patientId: "Patient ID",
  fullName: "Name",
  age: "Age",
  gender: "Gender",
  mobileNumber: "Mobile number",
  registeredVisitDate: "Registered date",
} as const;

export type ReceptionDirectorySort = keyof typeof receptionDirectoryFields;
export type ReceptionDirectoryQuery = {
  query: string;
  page: number;
  size: number;
  sort: ReceptionDirectorySort;
  direction: "asc" | "desc";
};

export const defaultReceptionDirectoryQuery: ReceptionDirectoryQuery = {
  query: "", page: 0, size: 20, sort: "registeredVisitDate", direction: "desc",
};

export function receptionDirectoryQueryString({ query, page, size, sort, direction }: ReceptionDirectoryQuery) {
  return new URLSearchParams({ query: query.trim(), page: String(page), size: String(size), sort, direction }).toString();
}
