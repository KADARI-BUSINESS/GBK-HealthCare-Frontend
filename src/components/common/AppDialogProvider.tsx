import { useCallback, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import ConfirmDialog from "./ConfirmDialog";
import {
  AppDialogContext,
  type AppDialogContextValue,
  type DialogAction,
  type DialogFormAction,
  type DialogFormField,
  type DialogFormValues,
  type DialogOptions,
  type FormOptions,
  type PromptOptions,
} from "./AppDialogContext";

type ConfirmRequest = {
  id: number;
  kind: "confirm" | "alert";
  options: DialogOptions;
  action?: DialogAction;
  resolve: (confirmed: boolean) => void;
};

type FormRequest = {
  id: number;
  kind: "form";
  options: DialogOptions;
  fields: readonly DialogFormField[];
  action?: DialogFormAction;
  resolve: (values: DialogFormValues | null) => void;
};

type DialogRequest = ConfirmRequest | FormRequest;
type DialogResult = boolean | DialogFormValues | null;

function isFormRequest(request: DialogRequest): request is FormRequest {
  return request.kind === "form";
}

function describeError(cause: unknown): string {
  return cause instanceof Error && cause.message.trim()
    ? cause.message
    : "The action could not be completed. Review the details and try again.";
}

export function AppDialogProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<DialogRequest | null>(null);
  const [formValues, setFormValues] = useState<DialogFormValues>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const activeRef = useRef<DialogRequest | null>(null);
  const queued = useRef<DialogRequest[]>([]);
  const sequence = useRef(0);
  const advanceTimer = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const hasOpenDialog = useRef(false);
  const firstFieldRef = useRef<HTMLElement | null>(null);

  const activate = useCallback((request: DialogRequest) => {
    activeRef.current = request;
    setActive(request);
    setFormValues(isFormRequest(request)
      ? Object.fromEntries(request.fields.map((field) => [field.name, field.defaultValue ?? ""]))
      : {});
    setBusy(false);
    setError("");
  }, []);

  const enqueue = useCallback((request: DialogRequest) => {
    if (!hasOpenDialog.current && advanceTimer.current === null) {
      hasOpenDialog.current = true;
      setIsOpen(true);
      activate(request);
      return;
    }
    queued.current.push(request);
  }, [activate]);

  const closeActive = useCallback((result: DialogResult) => {
    const request = activeRef.current;
    if (!request) return;
    activeRef.current = null;
    setActive(null);
    setBusy(false);
    setError("");
    if (request.kind === "form") {
      request.resolve(result && typeof result === "object" ? result : null);
    } else {
      request.resolve(result === true);
    }
    advanceTimer.current = window.setTimeout(() => {
      advanceTimer.current = null;
      const next = queued.current.shift();
      if (next) {
        activate(next);
      } else {
        hasOpenDialog.current = false;
        setIsOpen(false);
      }
    }, 190);
  }, [activate]);

  const confirm = useCallback((options: DialogOptions, action?: DialogAction) =>
    new Promise<boolean>((resolve) => {
      enqueue({ id: ++sequence.current, kind: "confirm", options, action, resolve });
    }), [enqueue]);

  const alert = useCallback((options: DialogOptions) =>
    new Promise<void>((resolve) => {
      enqueue({
        id: ++sequence.current,
        kind: "alert",
        options: { variant: "info", ...options },
        resolve: () => resolve(),
      });
    }), [enqueue]);

  const form = useCallback((options: FormOptions, action?: DialogFormAction) =>
    new Promise<DialogFormValues | null>((resolve) => {
      enqueue({ id: ++sequence.current, kind: "form", options, fields: options.fields, action, resolve });
    }), [enqueue]);

  const prompt = useCallback(async ({ field, ...options }: PromptOptions) => {
    const values = await form({ ...options, fields: [field] });
    return values?.[field.name] ?? null;
  }, [form]);

  const submitActive = useCallback(async () => {
    const request = activeRef.current;
    if (!request || busy) return;
    setError("");
    if (request.kind === "form") {
      const missing = request.fields.find((field) => field.required && !formValues[field.name]?.trim());
      if (missing) {
        setError(missing.requiredMessage ?? `${missing.label} is required.`);
        return;
      }
      const invalidNumber = request.fields.find((field) => {
        if (field.type !== "number") return false;
        const raw = formValues[field.name]?.trim() ?? "";
        if (!raw) return false;
        const value = Number(raw);
        return !Number.isFinite(value)
          || (field.min !== undefined && value < field.min)
          || (field.max !== undefined && value > field.max);
      });
      if (invalidNumber) {
        const bounds = [
          invalidNumber.min !== undefined ? `at least ${invalidNumber.min}` : "",
          invalidNumber.max !== undefined ? `no more than ${invalidNumber.max}` : "",
        ].filter(Boolean).join(" and ");
        setError(`${invalidNumber.label} must be a valid number${bounds ? ` (${bounds})` : ""}.`);
        return;
      }
    }

    if (!request.action) {
      closeActive(request.kind === "form" ? formValues : true);
      return;
    }

    setBusy(true);
    try {
      const result = request.kind === "form"
        ? await request.action(formValues)
        : await request.action();
      if (result === false) {
        setError("The action was not completed. Review the message and try again.");
        return;
      }
      closeActive(request.kind === "form" ? formValues : true);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }, [busy, closeActive, formValues]);

  const dismissActive = useCallback(() => {
    if (busy) return;
    closeActive(activeRef.current?.kind === "form" ? null : false);
  }, [busy, closeActive]);

  function renderField(field: DialogFormField, index: number) {
    const id = `app-dialog-${active?.id}-${field.name}`;
    const value = formValues[field.name] ?? "";
    const updateValue = (next: string) => setFormValues((current) => ({ ...current, [field.name]: next }));
    const ref = index === 0
      ? (element: HTMLElement | null) => { firstFieldRef.current = element; }
      : undefined;
    const common = {
      id,
      value,
      required: field.required,
      placeholder: field.placeholder,
      maxLength: field.maxLength,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => updateValue(event.target.value),
    };

    return <label className="confirm-dialog__field" htmlFor={id} key={field.name}>
      <span>{field.label}{field.required && <span aria-hidden="true"> *</span>}</span>
      {field.type === "textarea"
        ? <textarea {...common} ref={ref} />
        : field.type === "select"
          ? <select {...common} ref={ref}>
              {field.options?.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
          : <input
              {...common}
              ref={ref}
              type={field.type ?? "text"}
              min={field.min}
              max={field.max}
              step={field.step}
              inputMode={field.type === "number" ? "decimal" : undefined}
            />}
      {field.hint && <small>{field.hint}</small>}
    </label>;
  }

  const contextValue: AppDialogContextValue = {
    isOpen,
    confirm,
    alert,
    prompt,
    form,
  };

  return <AppDialogContext.Provider value={contextValue}>
    {children}
    {active && <ConfirmDialog
      key={active.id}
      open
      className={active.options.className}
      title={active.options.title}
      description={active.options.description}
      eyebrow={active.options.eyebrow}
      variant={active.options.variant ?? (active.kind === "form" ? "info" : "confirmation")}
      icon={active.options.icon}
      illustration={active.options.illustration}
      details={active.options.details}
      confirmLabel={active.options.confirmLabel ?? (active.kind === "alert" ? "Got it" : "Confirm")}
      cancelLabel={active.options.cancelLabel ?? "Cancel"}
      busyLabel={active.options.busyLabel}
      busy={busy}
      error={error}
      showCancel={active.kind !== "alert"}
      initialFocus={active.kind === "alert" ? "confirm" : "cancel"}
      initialFocusRef={active.kind === "form" ? firstFieldRef : undefined}
      role={active.kind === "alert" ? "alertdialog" : "dialog"}
      onCancel={dismissActive}
      onConfirm={() => { void submitActive(); }}
    >
      {active.kind === "form" && <div className="confirm-dialog__fields">
        {active.fields.map(renderField)}
      </div>}
      {active.options.children}
    </ConfirmDialog>}
  </AppDialogContext.Provider>;
}

