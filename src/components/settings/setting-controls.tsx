"use client";

// The interactive parts of a setting card: edit with a −/+ stepper, the history panel that
// slides in from the right, and restore. The page shows the change controls only with
// settings.update; the Server Functions and the database check again, including the range.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { History, Minus, Plus, X } from "lucide-react";

import {
  restoreSettingVersion,
  updateSetting,
  type SettingActionState,
} from "@/app/(app)/admin/settings/actions";
import { FieldError, FormMessage, SubmitButton } from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { formatSettingValue } from "@/lib/settings/format";

const small = `${buttonClass.secondary} h-9 px-3 text-[13px]`;
const stepButton =
  "inline-flex size-11 items-center justify-center rounded-lg border border-line-strong bg-card text-ink hover:bg-surface " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40 sm:size-10";

function Outcome({ state }: { state: SettingActionState }) {
  if (state.error) return <FormMessage tone="error">{state.error}</FormMessage>;
  if (state.done) return <FormMessage tone="success">{state.done}</FormMessage>;
  return null;
}

// ---------------------------------------------------------------------------------------
// Edit: a number field between − and + buttons. No confirmation: the form shows the range
// and what the change affects, Save is explicit, and History can put the old value back.
// ---------------------------------------------------------------------------------------
export function SettingEditor({
  settingId,
  name,
  value,
  unit,
  min,
  max,
  effect,
  historyButton,
}: {
  settingId: string;
  name: string;
  value: number;
  unit: string | null;
  min: number | null;
  max: number | null;
  /** What a change affects, shown under the field. */
  effect: string;
  /** The History button, shown next to Edit. */
  historyButton: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const id = useId();
  const [state, formAction, pending] = useActionState(
    async (prev: SettingActionState, formData: FormData) => {
      const result = await updateSetting(settingId, prev, formData);
      if (result.done) setEditing(false);
      return result;
    },
    {},
  );

  // Back on the Edit button after saving or cancelling, so keyboard users keep their place.
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const number = Number(draft);
  const valid = draft.trim() !== "" && Number.isInteger(number);
  const step = (by: number) => {
    const next = (valid ? number : value) + by;
    const clamped = Math.min(max ?? next, Math.max(min ?? next, next));
    setDraft(String(clamped));
  };
  const range =
    min !== null && max !== null
      ? `Allowed: ${formatSettingValue(min, unit)} to ${formatSettingValue(max, unit)}.`
      : "";
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  if (!editing) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            ref={editButton}
            type="button"
            onClick={() => {
              setDraft(String(value));
              setEditing(true);
            }}
            className={small}
            aria-label={`Edit ${name}, currently ${formatSettingValue(value, unit)}`}
          >
            Edit
          </button>
          {historyButton}
        </div>
        {state.done && <Outcome state={state} />}
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3 rounded-lg bg-surface p-3">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        New value{unit ? ` (${unit})` : ""}
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={pending || (min !== null && valid && number <= min)}
          className={stepButton}
          aria-label={`Decrease ${name}`}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <input
          id={id}
          name="value"
          type="number"
          inputMode="numeric"
          step={1}
          min={min ?? undefined}
          max={max ?? undefined}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          required
          autoFocus
          autoComplete="off"
          aria-invalid={state.fieldError ? true : undefined}
          aria-describedby={`${hintId}${state.fieldError ? ` ${errorId}` : ""}`}
          className={`h-11 ${max !== null && max > 999999 ? "w-36" : "w-20"} rounded-lg border border-line-strong bg-card text-center font-heading text-lg font-semibold tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand sm:h-10`}
        />
        <button
          type="button"
          onClick={() => step(1)}
          disabled={pending || (max !== null && valid && number >= max)}
          className={stepButton}
          aria-label={`Increase ${name}`}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
        {unit && <span className="text-sm text-muted">{unit}</span>}
      </div>
      <p id={hintId} className="text-[13px] text-muted">
        {`${range} ${effect}`.trim()}
      </p>
      <FieldError id={errorId} error={state.fieldError} />
      {state.error && <Outcome state={state} />}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingText="Saving…" fullWidth={false}>
          Save
        </SubmitButton>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={pending}
          className={buttonClass.secondary}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------
// History: a panel sliding in from the right, with a timeline of values. A native <dialog>
// opened with showModal(): focus stays inside, Escape closes it, focus returns to the button.
// ---------------------------------------------------------------------------------------
export interface HistoryEntry {
  id: string;
  value: number;
  kind: "initial" | "changed" | "restored";
  changedAt: string;
  changedBy: string | null;
  isCurrent: boolean;
}

const KIND_LABELS: Record<HistoryEntry["kind"], string> = {
  initial: "Starting value",
  changed: "Changed",
  restored: "Restored",
};

export function SettingHistoryPanel({
  name,
  unit,
  currentValue,
  entries,
  total,
  canRestore,
  effect,
  footer,
}: {
  name: string;
  unit: string | null;
  currentValue: number;
  entries: HistoryEntry[];
  total: number;
  canRestore: boolean;
  effect: string;
  /** Shown under the timeline, for example a link to Change History. */
  footer?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonClass.ghost} h-9 px-2.5 text-[13px]`}
        aria-label={`${name} history, ${total} ${total === 1 ? "entry" : "entries"}`}
      >
        <History aria-hidden="true" className="size-4" />
        History ({total})
      </button>

      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={(e) => {
          // The Restore confirmation inside this panel also fires "close" here (React passes
          // it up); only this panel's own close should shut it.
          if (e.target === e.currentTarget) setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false); // a click on the dimmed backdrop
        }}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-[min(26rem,100vw)] max-w-none border-l border-line bg-card p-0 text-ink shadow-2xl transition-transform duration-200 ease-out backdrop:bg-ink/30 starting:open:translate-x-full motion-reduce:transition-none"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 id={titleId} className="font-heading text-lg font-semibold">
                {name}
              </h2>
              <p className="text-[13px] text-muted">
                History · now {formatSettingValue(currentValue, unit)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={`${buttonClass.ghost} size-11 px-0 sm:size-10`}
              aria-label="Close history"
            >
              <X aria-hidden="true" className="size-6" strokeWidth={2.25} />
            </button>
          </div>

          <ol className="flex-1 overflow-y-auto px-5 py-4">
            {entries.map((e, i) => (
              <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
                {i < entries.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[7px] top-5 h-[calc(100%-1rem)] w-px bg-line"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`mt-1 size-[15px] shrink-0 rounded-full border-2 ${
                    e.isCurrent ? "border-brand bg-brand" : "border-line-strong bg-card"
                  }`}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-heading font-semibold tabular-nums">
                      {formatSettingValue(e.value, unit)}
                    </p>
                    {e.isCurrent && (
                      <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-hover">
                        Current
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-muted">
                    {KIND_LABELS[e.kind]} · <LocalDateTime value={e.changedAt} />
                    {e.kind !== "initial" && <> · by {e.changedBy ?? "a removed user"}</>}
                  </p>
                  {canRestore && !e.isCurrent && e.value !== currentValue && (
                    <RestoreVersion
                      versionId={e.id}
                      name={name}
                      value={e.value}
                      currentValue={currentValue}
                      unit={unit}
                      effect={effect}
                      onRestored={() => setOpen(false)}
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>

          {footer && <div className="border-t border-line px-5 py-3 text-[13px]">{footer}</div>}
        </div>
      </dialog>
    </>
  );
}

// ---------------------------------------------------------------------------------------
// Restore an earlier value, after confirming. Saved as a new version.
// ---------------------------------------------------------------------------------------
function RestoreVersion({
  versionId,
  name,
  value,
  currentValue,
  unit,
  effect,
  onRestored,
}: {
  versionId: string;
  name: string;
  value: number;
  currentValue: number;
  unit: string | null;
  effect: string;
  onRestored: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState(async () => {
    const result = await restoreSettingVersion(versionId);
    if (result.done) {
      setOpen(false);
      onRestored();
    }
    return result;
  }, {});

  const label = formatSettingValue(value, unit);
  return (
    <div className="space-y-1 pt-1">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonClass.secondary} h-8 px-3 text-[13px]`}
        aria-label={`Restore ${name} to ${label}`}
      >
        Restore
      </button>
      {!open && state.error && <Outcome state={state} />}

      <ConfirmDialog
        open={open}
        title={`Restore ${name}`}
        confirmLabel="Restore"
        pendingLabel="Restoring…"
        pending={pending}
        onConfirm={() => startTransition(() => dispatch())}
        onClose={() => setOpen(false)}
      >
        <p>
          Change {name} from <strong>{formatSettingValue(currentValue, unit)}</strong> back to{" "}
          <strong>{label}</strong>?
        </p>
        <p className="text-muted">{effect} The change is recorded in the history.</p>
        {state.error && <Outcome state={state} />}
      </ConfirmDialog>
    </div>
  );
}
