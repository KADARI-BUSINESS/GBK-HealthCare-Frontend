import { useId, useRef, useState } from "react";
import ConfirmDialog from "./common/ConfirmDialog";
import DatePicker from "./common/DatePicker";
import FollowUpDatePresets from "./FollowUpDatePresets";
import { validateRescheduleDate } from "./followUpSchedule";
import { clinicCalendarDate, formatClinicDate } from "./common/clinicCalendarDate";

type FollowUpDraft = { followUpDate: string; followUpNotes: string };

type EditFollowUpModalProps = {
  patientName: string;
  patientId: number;
  previousVisitDate?: string;
  initialDraft: FollowUpDraft;
  onClose: () => void;
  onSave: (draft: FollowUpDraft) => Promise<void>;
};

export default function EditFollowUpModal({ patientName, patientId, previousVisitDate, initialDraft, onClose, onSave }: EditFollowUpModalProps) {
  const id = useId();
  const [draft, setDraft] = useState(initialDraft);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const today = clinicCalendarDate();
  const validDate = validateRescheduleDate(draft.followUpDate, today);

  async function save() {
    if (!validateRescheduleDate(draft.followUpDate, clinicCalendarDate()) || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the follow-up. Please try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function close() {
    if (!pending.current) onClose();
  }

  return (
    <ConfirmDialog
      open
      className="edit-follow-up-dialog"
      title={saved ? "Follow-up updated successfully!" : "Reschedule follow-up"}
      description={saved ? "The follow-up schedule has been saved." : "Update the appointment date and follow-up notes."}
      eyebrow={saved ? "FOLLOW-UP SAVED" : "PATIENT FOLLOW-UP"}
      variant={saved ? "success" : "confirmation"}
      icon={saved ? undefined : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="4" y="6" width="16" height="15" rx="2" /><path d="M4 10h16M8 4v4m8-4v4m-7 7 2 2 4-4" /></svg>}
      details={saved ? [
        { label: "Patient", value: patientName },
        { label: "Updated follow-up date", value: formatClinicDate(draft.followUpDate) },
      ] : [
        { label: "Patient", value: patientName },
        { label: "Patient ID", value: patientId },
        { label: "Previous visit", value: formatClinicDate(previousVisitDate) },
        { label: "Status", value: "Scheduled" },
      ]}
      busy={saving}
      busyLabel="Saving changes…"
      confirmDisabled={!saved && !validDate}
      showCancel={!saved}
      confirmLabel={saved ? "Done" : "Save changes"}
      initialFocus={saved ? "confirm" : "cancel"}
      onCancel={close}
      onConfirm={saved ? close : save}
      error={error}
    >
      {!saved && (
        <div className="edit-follow-up-fields">
          <div>
            <label htmlFor={`${id}-date`}>Follow-up date</label>
            <FollowUpDatePresets today={today} value={draft.followUpDate} disabled={saving} onChange={followUpDate => setDraft(previous => ({ ...previous, followUpDate }))} />
            <DatePicker
              id={`${id}-date`}
              label="Follow-up date"
              value={draft.followUpDate}
              onChange={(followUpDate) => setDraft((previous) => ({ ...previous, followUpDate }))}
              required
              minDate={today}
              clearable
              disabled={saving}
            />
            {!validDate && <p className="schedule-date-error" role="status">Choose today or a future review date.</p>}
          </div>
          <div>
            <label htmlFor={`${id}-notes`}>Follow-up notes <span>(optional)</span></label>
            <textarea
              id={`${id}-notes`}
              rows={4}
              maxLength={2000}
              value={draft.followUpNotes}
              onChange={(event) => setDraft({ ...draft, followUpNotes: event.target.value })}
              placeholder="Enter follow-up instructions"
              disabled={saving}
            />
          </div>
        </div>
      )}
    </ConfirmDialog>
  );
}
