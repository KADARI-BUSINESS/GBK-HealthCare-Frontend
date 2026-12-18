import { API_BASE_URL } from "../config/api";
import { authenticatedFetch } from "../auth/session";

export type PrescriptionItem = { id?: number; medicineName: string; dosage: string; route: string; frequency: string; duration: string; quantity: number; instructions: string; startDate: string };
export type Prescription = { id: number; patientVisitId: number; doctorId: number; revision: number; status: "DRAFT" | "SIGNED" | "DISCARDED"; discardToken?: string | null; doctorFullName?: string | null; doctorMedicalRegistrationNumber?: string | null; supersedesPrescriptionId: number | null; notes: string | null; createdAt: string; signedAt: string | null; items: PrescriptionItem[] };
export type Investigation = { id: number; patientVisitId: number; doctorId: number; type: "LAB" | "IMAGING" | "OTHER"; name: string; indication: string | null; priority: "ROUTINE" | "URGENT" | "STAT"; status: "ORDERED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED"; orderedAt: string; updatedAt: string };
export type Referral = { id: number; patientVisitId: number; doctorId: number; specialty: string; providerOrFacility: string | null; clinicalReason: string; priority: "ROUTINE" | "URGENT" | "STAT"; instructions: string | null; status: "CREATED" | "SENT" | "ACCEPTED" | "COMPLETED" | "CANCELLED"; createdAt: string; updatedAt: string };
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(`${API_BASE_URL}/api/doctor-opd${path}`, { ...init, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
  if (!response.ok) { let message = `Clinical order request failed (HTTP ${response.status}).`; try { const body = await response.json() as { detail?: string; message?: string }; message = body.detail || body.message || message; } catch { /* use status */ } throw new Error(message); }
  return await response.json() as T;
}
const q = (id: number) => `/queue/${id}`;
export const listPrescriptions = (id: number, signal?: AbortSignal) => request<Prescription[]>(`${q(id)}/prescriptions?includeDiscarded=true`, { signal });
export const createPrescription = (id: number, data: Omit<Prescription,"id"|"patientVisitId"|"doctorId"|"revision"|"status"|"supersedesPrescriptionId"|"createdAt"|"signedAt"|"discardToken"|"doctorFullName"|"doctorMedicalRegistrationNumber"> & { supersedesPrescriptionId?: number | null }) => request<Prescription>(`${q(id)}/prescriptions`, { method:"POST", body:JSON.stringify(data) });
export const updatePrescription = (id: number, prescriptionId: number, data: { notes: string; items: PrescriptionItem[]; expectedToken: string }) => request<Prescription>(`${q(id)}/prescriptions/${prescriptionId}`, { method:"PUT", body:JSON.stringify(data) });
export const signPrescription = (id: number, prescriptionId: number, expectedToken: string) => request<Prescription>(`${q(id)}/prescriptions/${prescriptionId}/sign`, { method:"POST", body:JSON.stringify({expectedToken}) });
export const discardSavedPrescription = (id: number, prescriptionId: number, expectedToken: string) => request<Prescription>(`${q(id)}/prescriptions/${prescriptionId}/discard`, { method:"POST", body:JSON.stringify({expectedToken}) });
export const listInvestigations = (id: number, signal?: AbortSignal) => request<Investigation[]>(`${q(id)}/investigation-orders`, { signal });
export const createInvestigation = (id: number, data: {type: Investigation["type"]; name:string; indication:string; priority:Investigation["priority"]}) => request<Investigation>(`${q(id)}/investigation-orders`, {method:"POST",body:JSON.stringify(data)});
export const setInvestigationStatus = (id:number, orderId:number,status:Investigation["status"]) => request<Investigation>(`${q(id)}/investigation-orders/${orderId}/status`,{method:"PUT",body:JSON.stringify({status})});
export const listReferrals = (id: number, signal?: AbortSignal) => request<Referral[]>(`${q(id)}/referrals`, { signal });
export const createReferral = (id:number,data:{specialty:string;providerOrFacility:string;clinicalReason:string;priority:Referral["priority"];instructions:string}) => request<Referral>(`${q(id)}/referrals`,{method:"POST",body:JSON.stringify(data)});
export const setReferralStatus = (id:number,referralId:number,status:Referral["status"]) => request<Referral>(`${q(id)}/referrals/${referralId}/status`,{method:"PUT",body:JSON.stringify({status})});

// Read-only catalogue API, separate from the doctor OPD order endpoints.
export type MedicineCatalogueItem = {
  medicineCode: string;
  medicineName: string;
  productName: string;
  manufacturer: string;
  genericCode: string;
  genericName: string;
  substanceNames: string;
  dosageForm: string;
  administrationRoutes: string;
  sourceLicenceStatus: string;
  sourceVersion: string;
};

export const MEDICINE_SEARCH_LIMIT = 30;
const catalogueFields = [
  "medicineCode", "medicineName", "productName", "manufacturer", "genericCode", "genericName",
  "substanceNames", "dosageForm", "administrationRoutes", "sourceLicenceStatus", "sourceVersion",
] as const;

export async function searchMedicineCatalogue(term: string, signal?: AbortSignal): Promise<MedicineCatalogueItem[]> {
  const query = new URLSearchParams({ q: term.trim(), limit: String(MEDICINE_SEARCH_LIMIT) });
  const response = await authenticatedFetch(`${API_BASE_URL.replace(/\/$/, "")}/api/medicines/search?${query}`, {
    signal, headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Medicine catalogue unavailable (HTTP ${response.status}).`);
  const data: unknown = await response.json();
  if (!Array.isArray(data) || data.length > MEDICINE_SEARCH_LIMIT || !data.every(item =>
    item !== null && typeof item === "object" &&
    catalogueFields.every(field => typeof (item as Record<string, unknown>)[field] === "string") &&
    /^[0-9]{1,24}$/.test(item.medicineCode) && /^[0-9]{1,24}$/.test(item.genericCode) &&
    item.medicineName.trim().length > 0
  )) {
    throw new Error("Invalid medicine catalogue response.");
  }
  return data as MedicineCatalogueItem[];
}
