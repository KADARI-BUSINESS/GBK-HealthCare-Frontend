import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import "./ConfirmDialog.css";

export type ConfirmDialogVariant = "confirmation" | "success" | "warning" | "danger" | "error" | "info";

export type ConfirmDialogDetail = {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
};

type ConfirmDialogProps = {
  open: boolean;
  className?: string;
  title: string;
  description: string;
  eyebrow?: string;
  variant?: ConfirmDialogVariant;
  icon?: ReactNode;
  illustration?: ReactNode;
  details?: readonly ConfirmDialogDetail[];
  children?: ReactNode;
  error?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  confirmIcon?: ReactNode;
  busy?: boolean;
  confirmDisabled?: boolean;
  busyLabel?: string;
  showCancel?: boolean;
  initialFocus?: "cancel" | "confirm";
  initialFocusRef?: RefObject<HTMLElement | null>;
  role?: "dialog" | "alertdialog";
  onCancel: () => void;
  onConfirm: () => void;
};

function VariantIcon({ variant }: { variant: ConfirmDialogVariant }) {
  if (variant === "warning") {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.8 21 20H3L12 3.8Z" /><path d="M12 9v5" /><path d="M12 17.4h.01" />
    </svg>;
  }
  if (variant === "danger") {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.3" /><path d="M12 16.7h.01" />
    </svg>;
  }
  if (variant === "error") {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" />
    </svg>;
  }
  if (variant === "info") {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" />
    </svg>;
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="m5.5 12.5 4.1 4.1L18.8 7.6" />
  </svg>;
}

function ConfirmDialog({
  open,
  className,
  title,
  description,
  eyebrow = "PLEASE CONFIRM",
  variant = "confirmation",
  icon,
  illustration,
  details,
  children,
  error,
  cancelLabel = "Cancel",
  confirmLabel = "Confirm",
  confirmIcon,
  busy = false,
  confirmDisabled = false,
  busyLabel = "Processing…",
  showCancel = true,
  initialFocus = "cancel",
  initialFocusRef,
  role = "dialog",
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  // Billing uses a native modal dialog. A body portal alone cannot appear
  // above its top layer. Keep this choice for the lifetime of this request.
  const [useNativeLayer] = useState(() =>
    typeof document !== "undefined" && Boolean(document.querySelector("dialog.patient-billing-drawer[open]")),
  );
  const nativeLayerRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(busy);
  const onCancelRef = useRef(onCancel);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const confirmPendingRef = useRef(false);
  const wasOpenRef = useRef(open);
  const closingRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const present = open || exiting;

  useLayoutEffect(() => {
    busyRef.current = busy;
    onCancelRef.current = onCancel;
  }, [busy, onCancel]);

  useLayoutEffect(() => {
    if (!open || !busy) confirmPendingRef.current = false;
  }, [busy, open]);

  useLayoutEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      if (closingRef.current) {
        closingRef.current = false;
        setExiting(false);
      }
      return;
    }
    if (!wasOpenRef.current) return;

    wasOpenRef.current = false;
    closingRef.current = true;
    setExiting(true);
    const timeout = window.setTimeout(() => {
      closingRef.current = false;
      setExiting(false);
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [open]);

  useEffect(() => {
    if (!present) return;

    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const nativeLayer = nativeLayerRef.current;
    if (nativeLayer && !nativeLayer.open) nativeLayer.showModal();
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (initialFocusRef?.current
      ?? (initialFocus === "confirm" ? confirmButtonRef.current : cancelButtonRef.current)
      ?? confirmButtonRef.current)?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current && !confirmPendingRef.current && !closingRef.current) onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      if (nativeLayer?.open) nativeLayer.close();
      if (previouslyFocusedRef.current?.isConnected) previouslyFocusedRef.current.focus();
      previouslyFocusedRef.current = null;
    };
  }, [initialFocus, initialFocusRef, present]);

  function stopDialogKeyPropagation(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!busy && !confirmPendingRef.current && !exiting) onCancel();
    }
  }

  function confirm() {
    if (busyRef.current || confirmDisabled || closingRef.current || confirmPendingRef.current) return;
    confirmPendingRef.current = true;
    try {
      onConfirm();
    } catch (cause) {
      confirmPendingRef.current = false;
      throw cause;
    }
  }

  if (!present) return null;

  const content = (
    <div className={`confirm-dialog-overlay${exiting ? " is-closing" : ""}`}>
      <section
        ref={dialogRef}
        className={`confirm-dialog confirm-dialog--${variant}${className ? ` ${className}` : ""}${exiting ? " is-closing" : ""}`}
        role={useNativeLayer ? undefined : role}
        aria-modal={useNativeLayer ? undefined : true}
        aria-labelledby={useNativeLayer ? undefined : titleId}
        aria-describedby={useNativeLayer ? undefined : error ? `${descriptionId} ${errorId}` : descriptionId}
        aria-busy={busy}
        tabIndex={-1}
        onKeyDown={stopDialogKeyPropagation}
      >
        <div className="confirm-dialog__hero">
          <div className="confirm-dialog__copy">
            <div className="confirm-dialog__icon" aria-hidden="true">{icon ?? <VariantIcon variant={variant} />}</div>
            <p className="confirm-dialog__eyebrow">{eyebrow}</p>
            <h2 id={titleId}>{title}</h2>
            <p id={descriptionId} className="confirm-dialog__description">{description}</p>
          </div>
          {illustration && <div className="confirm-dialog__illustration" aria-hidden="true">{illustration}</div>}
        </div>
        {details && details.length > 0 && <dl className="confirm-dialog__details">
          {details.map((detail, index) => <div className="confirm-dialog__detail" key={`${detail.label}-${index}`}>
            {detail.icon && <span className="confirm-dialog__detail-icon" aria-hidden="true">{detail.icon}</span>}
            <div className="confirm-dialog__detail-copy">
              <dt>{detail.label}</dt>
              <dd>{detail.value}</dd>
            </div>
          </div>)}
        </dl>}
        {children && <div className="confirm-dialog__content">{children}</div>}
        {error && <p id={errorId} className="confirm-dialog__error" role="alert">{error}</p>}
        <div className="confirm-dialog__actions">
          {showCancel && <button
              ref={cancelButtonRef}
              type="button"
              className="confirm-dialog__cancel"
              disabled={busy || exiting}
              onClick={onCancel}
            >
              {cancelLabel}
            </button>}
          <button
            ref={confirmButtonRef}
            type="button"
            className="confirm-dialog__confirm"
            disabled={busy || exiting || confirmDisabled}
            onClick={confirm}
          >
            {busy ? <><span className="confirm-dialog__spinner" aria-hidden="true" />{busyLabel}</>
              : <>{confirmIcon && <span className="confirm-dialog__confirm-icon" aria-hidden="true">{confirmIcon}</span>}{confirmLabel}</>}
          </button>
        </div>
      </section>
    </div>
  );

  return createPortal(
    useNativeLayer ? (
      <dialog
        ref={nativeLayerRef}
        className="billing-confirm-native-layer"
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={error ? `${descriptionId} ${errorId}` : descriptionId}
        onCancel={(event) => {
          // Escape is already handled by the shared confirmation logic.
          event.preventDefault();
        }}
      >
        {content}
      </dialog>
    ) : content,
    document.body,
  );
}

export default ConfirmDialog;
