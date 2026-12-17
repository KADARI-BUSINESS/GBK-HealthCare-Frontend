import { useId, useState } from "react";
import { dateAfterClinicDays, emptyFollowUpPlan, followUpPlanError, type FollowUpPlan } from "../api/nextFollowUp";
import { clinicCalendarDate, formatClinicDate } from "./common/clinicCalendarDate";
import "./NextFollowUpPlan.css";

export default function NextFollowUpPlan({ plan, onChange, disabled = false, signed = false }: {
  plan: FollowUpPlan;
  onChange: (value: FollowUpPlan) => void;
  disabled?: boolean;
  signed?: boolean;
}) {
  const id = useId();
  const [today] = useState(() => clinicCalendarDate());
  const error = followUpPlanError(plan, today);
  const choices = [3, 7, 14, 30];
  const isPreset = choices.some(days => dateAfterClinicDays(today, days) === plan.date);
  return <section className="next-followup-plan" aria-labelledby={id + "-heading"}>
    <header>
      <div><h3 id={id + "-heading"}>Next follow-up <span>Optional</span></h3>
        <p>{signed ? "Choose the next review date." : "Scheduled after signing. Not saved with a draft."}</p></div>
      {plan.enabled && plan.date && <div className="next-followup-date"><span>Planned follow-up</span><strong>{formatClinicDate(plan.date)}</strong></div>}
    </header>
    <div className="next-followup-choices" role="group" aria-label="Follow-up interval">
      <button type="button" disabled={disabled} aria-pressed={!plan.enabled} onClick={() => onChange({ ...emptyFollowUpPlan })}><strong>None</strong><small>No follow-up</small></button>
      {choices.map(days => {
        const date = dateAfterClinicDays(today, days);
        return <button type="button" key={days} disabled={disabled} aria-pressed={plan.enabled && plan.date === date}
          onClick={() => onChange({ ...plan, enabled: true, date })}><strong>{days} days</strong><small>{formatClinicDate(date)}</small></button>;
      })}
      <button type="button" disabled={disabled} aria-pressed={plan.enabled && !isPreset}
        onClick={() => onChange({ ...plan, enabled: true, date: "" })}><strong>Custom</strong><small>Pick a date</small></button>
    </div>
    {plan.enabled && <div className="next-followup-fields">
      <label htmlFor={id + "-date"}>Review date
        <input id={id + "-date"} type="date" min={today} value={plan.date} disabled={disabled}
          onChange={event => onChange({ ...plan, date: event.target.value })} />
      </label>
      <label htmlFor={id + "-notes"}>Notes (optional)
        <textarea id={id + "-notes"} rows={2} maxLength={2000} value={plan.notes} disabled={disabled}
          placeholder="Instructions for the next visit" onChange={event => onChange({ ...plan, notes: event.target.value })}/>
      </label>
      {error && <p role="status" className="next-followup-error">{error}</p>}
    </div>}
  </section>;
}
