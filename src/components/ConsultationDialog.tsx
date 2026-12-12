import { useEffect, useId, useRef, type ReactNode } from "react";
import "./ConsultationDialog.css";

export default function ConsultationDialog({ title, variant, busy = false, onDismiss, children, actions }: {
  title: string;
  variant: "drawer" | "review";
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

  return <dialog ref={dialog} className={`consultation-dialog consultation-dialog--${variant}`}
    aria-labelledby={titleId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onDismiss();
    }}>
    <div className="consultation-dialog-layout">
      <header>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="button-secondary" disabled={busy} onClick={onDismiss}>Close</button>
      </header>
      <div className="consultation-dialog-body">{children}</div>
      <footer>{actions}</footer>
    </div>
  </dialog>;
}
