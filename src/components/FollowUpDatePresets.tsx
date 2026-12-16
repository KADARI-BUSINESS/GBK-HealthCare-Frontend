import { schedulePresetDate } from "./followUpSchedule";
import "./FollowUpScheduleRefinement.css";

export default function FollowUpDatePresets({ today, value, onChange, disabled = false }: {
  today: string; value: string; onChange: (date: string) => void; disabled?: boolean;
}) {
  const intervals = [3, 7, 14, 30];
  return <div className="followup-date-presets" role="group" aria-label="Review date presets">
    {intervals.map(days => <button key={days} type="button" disabled={disabled}
      aria-pressed={value === schedulePresetDate(today, days)} onClick={() => onChange(schedulePresetDate(today, days))}>{days} days</button>)}
    <button type="button" disabled={disabled} aria-pressed={!intervals.some(days => value === schedulePresetDate(today, days))}
      onClick={() => onChange("")}>Custom</button>
  </div>;
}
