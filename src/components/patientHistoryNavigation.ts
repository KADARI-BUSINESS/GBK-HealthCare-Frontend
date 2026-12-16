export type VisitIdentity = { id: number; visitNumber: number; visitDate: string | null };
type SearchableVisit = VisitIdentity & { diagnosis?: string | null; doctor?: string | null; chiefComplaints?: string | null };
type FollowUpIdentity = { id: number; status: string; followUpDate: string };

export function compareVisitsNewestFirst(left: VisitIdentity, right: VisitIdentity) {
  return (right.visitDate ?? "").localeCompare(left.visitDate ?? "") || right.visitNumber - left.visitNumber || right.id - left.id;
}

export function selectedHistoryVisit<T extends VisitIdentity>(ordered: readonly T[], requestedId?: number | null): T | undefined {
  // An explicitly requested/unavailable record must not silently become another visit.
  return requestedId == null ? ordered[0] : ordered.find(visit => visit.id === requestedId);
}

export function matchesHistoryVisit(visit: SearchableVisit, query: string, formattedDate: string) {
  const search = query.trim().toLowerCase();
  return !search || [String(visit.id), `#${visit.id}`, `Visit #${visit.visitNumber}`, String(visit.visitNumber),
    visit.visitDate, formattedDate, visit.diagnosis, visit.doctor, visit.chiefComplaints]
    .some(value => value?.toLowerCase().includes(search));
}

export function prioritizeFollowUps<T extends FollowUpIdentity>(records: readonly T[]): T[] {
  const rank = (status: string) => ["SCHEDULED", "CHECKED_IN", "IN_PROGRESS"].includes(status) ? 0 : 1;
  return [...records].sort((left, right) => rank(left.status) - rank(right.status)
    || (rank(left.status) === 0 ? left.followUpDate.localeCompare(right.followUpDate) : right.followUpDate.localeCompare(left.followUpDate))
    || right.id - left.id);
}

export function blocksNewFollowUp(records: readonly FollowUpIdentity[]) {
  return records.some(record => !["CANCELLED", "MISSED"].includes(record.status));
}

export function readableHistoryStatus(status: string) {
  if (status === "COMPLETE") return "Complete";
  return status.toLowerCase().replace(/_/g, " ").replace(/^./, character => character.toUpperCase());
}
