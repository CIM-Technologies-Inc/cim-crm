"use client";

// Accessible form building blocks (kickoff §7.2, §8.5): visible labels, errors linked to the
// field and announced to screen readers, never colour alone, visible focus.
import { useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import { Select, controlClass } from "@/components/ui/select";

const inputClass = controlClass;

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name"> {
  id: string;
  name: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  /**
   * Required fields show a red asterisk after the label. Turn it off where every field is
   * obviously required: the sign-in pages and forms with a single field.
   */
  hideRequiredMark?: boolean;
}

export function TextField({
  id,
  name,
  label,
  error,
  hint,
  hideRequiredMark,
  ...input
}: FieldProps) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {input.required && !hideRequiredMark && <RequiredMark />}
      </label>
      {hint && (
        <div id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </div>
      )}
      <input
        id={id}
        name={name}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

export function PasswordField({
  id,
  name,
  label,
  error,
  hint,
  hideRequiredMark,
  "aria-describedby": extraDescribedBy,
  ...input
}: FieldProps) {
  const [visible, setVisible] = useState(false);
  const describedBy = [extraDescribedBy, hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {input.required && !hideRequiredMark && <RequiredMark />}
      </label>
      {hint && (
        <div id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </div>
      )}
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          className={`${inputClass} pr-11`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={id}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
          <span className="sr-only">{visible ? `Hide ${label}` : `Show ${label}`}</span>
        </button>
      </div>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

export function SelectField({
  id,
  name,
  label,
  error,
  options,
  placeholder,
  defaultValue,
  required,
  onChange,
}: {
  id: string;
  name: string;
  label: string;
  error?: string;
  options: readonly { value: string; label: string }[];
  placeholder: string;
  defaultValue?: string;
  required?: boolean;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {required && <RequiredMark />}
      </label>
      <Select
        id={id}
        name={name}
        defaultValue={defaultValue ?? ""}
        required={required}
        onChange={onChange}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

/**
 * The red asterisk after a required field's label. Screen readers hear the words instead
 * ("required", or e.g. "required before submitting"), never "star".
 */
export function RequiredMark({ text = "required" }: { text?: string }) {
  return (
    <>
      <span aria-hidden="true" className="ml-0.5 font-semibold text-danger">
        *
      </span>
      <span className="sr-only"> ({text})</span>
    </>
  );
}

/** The line at the top of a form that explains the asterisk. */
export function RequiredLegend() {
  return (
    <p className="text-[13px] text-muted">
      <span aria-hidden="true" className="font-semibold text-danger">
        *
      </span>{" "}
      Required
    </p>
  );
}

export function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} className="text-sm font-medium text-danger">
      <span aria-hidden="true">⚠ </span>
      {error}
    </p>
  );
}

/** A message for the whole form. Errors are announced at once; notices politely. */
export function FormMessage({
  tone,
  children,
}: {
  tone: "error" | "notice" | "success";
  children: ReactNode;
}) {
  const styles = {
    error: "border-danger bg-danger-soft text-danger-ink",
    notice: "border-line bg-surface text-ink",
    success: "border-brand bg-brand-soft text-brand",
  }[tone];
  const label = { error: "Error:", notice: "Note:", success: "Done:" }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg border-l-4 px-3 py-2 text-sm ${styles}`}
    >
      <span className="font-semibold">{label} </span>
      {children}
    </div>
  );
}

export function SubmitButton({
  pending,
  children,
  pendingText,
  fullWidth = true,
}: {
  pending: boolean;
  children: ReactNode;
  pendingText: string;
  /** Full width on the sign-in pages; content width in app forms. */
  fullWidth?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className={`${buttonClass.primary} disabled:cursor-wait ${fullWidth ? "w-full" : ""}`}
    >
      {pending ? pendingText : children}
    </button>
  );
}

export function PasswordRules({ id, rules }: { id: string; rules: readonly string[] }) {
  return (
    <div id={id} className="rounded-lg bg-surface px-3 py-2 text-sm text-ink">
      <p className="font-medium">Your new password must be:</p>
      <ul className="mt-1 list-disc pl-5">
        {rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
    </div>
  );
}
