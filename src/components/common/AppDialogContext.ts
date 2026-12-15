import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { ConfirmDialogDetail, ConfirmDialogVariant } from "./ConfirmDialog";

export type DialogAction = () => Promise<boolean | void>;
export type DialogFormAction = (values: DialogFormValues) => Promise<boolean | void>;
export type DialogFormValues = Record<string, string>;

export type DialogFormField = {
  name: string;
  label: string;
  type?: "text" | "number" | "textarea" | "select";
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  requiredMessage?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  maxLength?: number;
  options?: readonly { value: string; label: string }[];
};

export type DialogOptions = {
  className?: string;
  title: string;
  description: string;
  eyebrow?: string;
  variant?: ConfirmDialogVariant;
  icon?: ReactNode;
  illustration?: ReactNode;
  details?: readonly ConfirmDialogDetail[];
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  children?: ReactNode;
};

export type PromptOptions = DialogOptions & { field: DialogFormField };
export type FormOptions = DialogOptions & { fields: readonly DialogFormField[] };

export type AppDialogContextValue = {
  isOpen: boolean;
  confirm: (options: DialogOptions, action?: DialogAction) => Promise<boolean>;
  alert: (options: DialogOptions) => Promise<void>;
  prompt: (options: PromptOptions) => Promise<string | null>;
  form: (options: FormOptions, action?: DialogFormAction) => Promise<DialogFormValues | null>;
};

export const AppDialogContext = createContext<AppDialogContextValue | null>(null);

export function useAppDialogs(): AppDialogContextValue {
  const context = useContext(AppDialogContext);
  if (!context) throw new Error("useAppDialogs must be used within AppDialogProvider.");
  return context;
}
