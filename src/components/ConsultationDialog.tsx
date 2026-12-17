import { useEffect, useId, useRef, type ReactNode } from "react";
import "./ConsultationDialog.css";

export default function ConsultationDialog({ title, variant, presentation, busy = false, onDismiss, children, actions }: {
  title: string;
  variant: "drawer" | "review";
  presentation?: "signature-review" | "signature-completion";
  busy?: boolean;
  onDismiss: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialog} className={`consultation-dialog consultation-dialog--${variant}${presentation ? ` consultation-dialog--${presentation}` : ""}`}
    aria-labelledby={titleId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onDismiss();
    }}>
    <div className="consultation-dialog-layout">
      <header className={presentation === "signature-completion" ? "gbk-popup-success-header" : undefined}>
        {presentation === "signature-completion" ? <h2 id={titleId} className="gbk-popup-sr-only">{title}</h2> : presentation ? <div className="signature-dialog-title">
          <span className="signature-dialog-title-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3h8v4H8z M8 5H5v16h14V5h-3 M8 11h8 M8 15h5" />
          </svg></span>
          <h2 id={titleId}>{title}</h2>
        </div> : <h2 id={titleId}>{title}</h2>}
        <button type="button" className="button-secondary" disabled={busy} onClick={onDismiss} aria-label="Close dialog">{presentation === "signature-completion" ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg> : "Close"}</button>
      </header>
      <div className="consultation-dialog-body">{children}</div>
      <footer>{actions}</footer>
    </div>
  </dialog>;
}
