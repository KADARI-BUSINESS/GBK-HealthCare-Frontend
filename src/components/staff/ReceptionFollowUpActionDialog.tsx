import { useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { cancelReceptionFollowUp, markReceptionFollowUpMissed, type ReceptionFollowUpLifecycle } from "../../api/reception";
import { followUpActionError } from "../followUpSchedule";
import { ReceptionRequestError } from "../../api/receptionCheckInAttempt";
import { followUpActions, receptionClinicDate } from "./receptionFollowUpRules";

export type FollowUpAction = "cancel" | "missed";

type Props = {
  row: ReceptionFollowUpLifecycle;
  action: FollowUpAction;
  trigger: HTMLButtonElement;
  fallback: RefObject<HTMLSelectElement | null>;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export default function ReceptionFollowUpActionDialog({ row, action, trigger, fallback, onClose, onSuccess }: Props) {
  const title = useId();
  const description = useId();
  const reasonLabel = useId();
  const reasonLimitId = useId();
  const errorId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const errorNotice = useRef<HTMLParagraphElement>(null);
  const pending = useRef(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const isCancel = action === "cancel";
  const label = isCancel ? "Cancel follow-up" : "Mark as missed";

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    const fallbackControl = fallback.current;
    const root = document.documentElement;
    const originalOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    modal.showModal();
    reasonField.current?.focus();
    return () => {
      modal.close();
      root.style.overflow = originalOverflow;
      queueMicrotask(() => {
        if (modal.open) return;
        const focusTarget = trigger.isConnected ? trigger : fallbackControl;
        if (focusTarget?.isConnected) focusTarget.focus();
      });
    };
  }, [trigger, fallback]);

  useLayoutEffect(() => {
    if (confirmDiscard) cancelButton.current?.focus();
  }, [confirmDiscard]);

  useLayoutEffect(() => {
    if (error && !confirmDiscard) errorNotice.current?.focus();
  }, [error, confirmDiscard]);

  function requestClose() {
    if (pending.current) return;
    if (confirmDiscard) {
      setConfirmDiscard(false);
      requestAnimationFrame(() => reasonField.current?.focus());
    } else if (reason.trim()) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || confirmDiscard) return;
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 1000) {
      setReasonError(trimmed ? "The reason must be 1,000 characters or fewer." : "Enter a reason to continue.");
      requestAnimationFrame(() => reasonField.current?.focus());
      return;
    }
    const allowed = followUpActions(row, receptionClinicDate());
    if (!(isCancel ? allowed.canCancel : allowed.canMarkMissed)) {
      setError("This follow-up is no longer eligible for the selected action.");
      return;
    }

    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const update = isCancel ? cancelReceptionFollowUp : markReceptionFollowUpMissed;
      const updated = await update(row.followUpId, trimmed);
      if (updated.followUpId !== row.followUpId || updated.patientId !== row.patientId || updated.originalVisitId !== row.originalVisitId || updated.status !== (isCancel ? "CANCELLED" : "MISSED")) throw new Error("The server did not confirm this change. Close and refresh the schedule.");
      onSuccess(isCancel ? "Follow-up cancelled." : "Follow-up marked missed.");
    } catch (cause) {
      setError(cause instanceof ReceptionRequestError ? followUpActionError(cause.status, action) : cause instanceof TypeError || cause instanceof SyntaxError ? "The change was not confirmed. Close and refresh the schedule before retrying." : cause instanceof Error ? cause.message : "Could not confirm the change. Refresh the schedule.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="reception-follow-up-dialog" aria-labelledby={title} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); requestClose(); }
        if (event.key !== "Tab") return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), textarea:not(:disabled)")]
          .filter((control) => control.getClientRects().length > 0);
        const edge = event.shiftKey ? controls[0] : controls.at(-1);
        if (document.activeElement === edge || !controls.length) {
          event.preventDefault();
          (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
        }
      }}>
      <form className="reception-follow-up-dialog-form" noValidate onSubmit={(event) => void submit(event)}>
        <p className="reception-visually-hidden" role="status">{busy ? "Saving follow-up update…" : ""}</p>
        <h3 id={title}>{confirmDiscard ? "Discard your reason?" : label}</h3>
        <p id={description}>{confirmDiscard ? "The reason you entered will be cleared." : `${row.patientName} · Follow-up #${row.followUpId}`}</p>
        {!confirmDiscard && <label className="reception-emergency-note">
          <span id={reasonLabel}>Reason <span aria-hidden="true">*</span></span>
          <textarea ref={reasonField} value={reason} required maxLength={1000} disabled={busy} rows={3}
            aria-labelledby={reasonLabel} aria-invalid={Boolean(reasonError) || undefined}
            aria-describedby={reasonError ? `${reasonLimitId} ${errorId}` : reasonLimitId}
            onChange={(event) => {
              const value = event.target.value;
              setReason(value);
              if (value.trim() && value.length <= 1000) setReasonError("");
            }} />
          <span id={reasonLimitId} className="reception-search-note">{reason.length.toLocaleString()} of 1,000 characters</span>
          {reasonError && <span id={errorId} className="reception-field-error" role="alert">{reasonError}</span>}
        </label>}
        {!confirmDiscard && error && <p ref={errorNotice} tabIndex={-1} className="reception-drawer-error" role="alert">{error}</p>}
        <div className="reception-form-actions">
          {confirmDiscard ? <>
            <button type="button" ref={cancelButton} className="reception-cancel" onClick={requestClose}>Keep editing</button>
            <button type="button" className="reception-primary-button" onClick={onClose}>Discard reason</button>
          </> : <>
            <button type="button" className="reception-cancel" disabled={busy} onClick={requestClose}>Keep follow-up</button>
            <button type="submit" className="reception-primary-button" disabled={busy}>{busy ? "Saving…" : label}</button>
          </>}
        </div>
      </form>
    </dialog>
  );
}
