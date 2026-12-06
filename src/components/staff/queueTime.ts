const clinicClock = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric", minute: "2-digit", day: "numeric", month: "short",
  timeZone: "Asia/Kolkata",
});

export function formatClinicCheckIn(value: string): string {
  const localTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
  const date = new Date(localTimestamp.test(value) ? value + "+05:30" : value);
  return Number.isFinite(date.getTime()) ? clinicClock.format(date) + " IST" : "Time unavailable";
}

export function formatQueueElapsed(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "Duration unavailable";
  if (seconds < 60) return "< 1 min";
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`;
  const remainder = minutes % 60;
  if (hours) return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  return `${minutes} min`;
}
