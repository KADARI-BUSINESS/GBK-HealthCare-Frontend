import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";

type Props = {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
};

export default function PatientBillingDrawer({ open, title, subtitle, onClose, closeDisabled = false, children }: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open) {
      if (!element.open) element.showModal();
      const first = element.querySelector<HTMLElement>("button, input, select, textarea, [tabindex]:not([tabindex='-1'])");
      first?.focus();
    } else if (element.open) {
      element.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialog}
      className="patient-billing-drawer"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!closeDisabled) onClose(); }}
    >
      <div className="billing-drawer-frame">
        <header className="billing-drawer-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="billing-drawer-close" type="button" aria-label="Close billing drawer" disabled={closeDisabled} onClick={onClose}>×</button>
        </header>
        <div className="billing-drawer-body">{children}</div>
      </div>
    </dialog>
  );
}
