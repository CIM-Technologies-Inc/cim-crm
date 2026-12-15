"use client";

// Accessible form building blocks (kickoff §7.2, §8.5): visible labels, errors linked to the
// field and announced to screen readers, never colour alone, visible focus.
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

const inputClass =
  "block w-full rounded-md border border-line bg-card px-3 py-2 text-ink shadow-sm " +
  "focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-accent " +
  "aria-[invalid=true]:border-red-700";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name"> {
  id: string;
  name: string;
  label: string;
  error?: string;
  hint?: ReactNode;
}

export function TextField({ id, name, label, error, hint, ...input }: FieldProps) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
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
  "aria-describedby": extraDescribedBy,
  ...input
}: FieldProps) {
  const [visible, setVisible] = useState(false);
  const describedBy = [extraDescribedBy, hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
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
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-accent"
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

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} className="text-sm font-medium text-red-700">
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
    error: "border-red-700 bg-red-50 text-red-800",
    notice: "border-line bg-surface text-ink",
    success: "border-brand-accent bg-brand-accent-soft text-brand-primary",
  }[tone];
  const label = { error: "Error:", notice: "Note:", success: "Done:" }[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md border-l-4 px-3 py-2 text-sm ${styles}`}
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
}: {
  pending: boolean;
  children: ReactNode;
  pendingText: string;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className="w-full rounded-md bg-brand-primary px-4 py-2 font-semibold text-white hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent disabled:cursor-wait disabled:opacity-70"
    >
      {pending ? pendingText : children}
    </button>
  );
}

export function PasswordRules({ id, rules }: { id: string; rules: readonly string[] }) {
  return (
    <div id={id} className="rounded-md bg-surface px-3 py-2 text-sm text-ink">
      <p className="font-medium">Your new password must be:</p>
      <ul className="mt-1 list-disc pl-5">
        {rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
    </div>
  );
}
