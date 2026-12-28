"use client";

// Review of one list (migration 30): values added from campaign forms, and pairs of values
// that may mean the same thing. A reviewer keeps a value, merges it into another (everything
// that uses it moves, past campaigns included, and its name becomes an other name of the kept
// value), or marks a pair as not the same. Shown with lists.review or lists.update; the
// Server Functions and the database check again. Nothing is merged without a person deciding.
import { startTransition, useActionState, useId, useState } from "react";
import { Check, GitMerge, X } from "lucide-react";

import {
  keepListValue,
  markListValuesDistinct,
  mergeListValue,
  type ReviewActionState,
} from "@/app/(app)/admin/settings/actions";
import { FormDialogButton } from "@/components/campaigns/campaign-actions";
import { FieldError, FormMessage } from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { Select } from "@/components/ui/select";
import type { ListReview, PendingValue, PossibleDuplicate } from "@/lib/settings/lists";

import type { ListView } from "./list-controls";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-2.5 text-[13px]`;

const REASON: Record<string, string> = {
  same: "Same name apart from capitals, spaces or punctuation",
  plural: "Singular and plural",
  spelling: "Similar spelling",
  contains: "One name contains the other",
};

const MERGE_NOTE =
  "Every campaign that uses it switches to the value kept, past and closed campaigns included. Channel results for the same month are added together. The merged value is retired, and its name becomes another name of the value kept, so typing it on a form finds the value kept. This can't be undone.";

export function ListReviewPanel({ list, review }: { list: ListView; review: ListReview }) {
  const [message, setMessage] = useState<string | null>(null);
  const headingId = useId();
  const active = list.items.filter((i) => i.status === "active");
  const nothing = review.pending.length === 0 && review.duplicates.length === 0;

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-4 rounded-xl border border-line bg-card px-5 py-4 shadow-sm"
    >
      <div>
        <h2 id={headingId} className="font-heading text-base font-semibold text-ink">
          Review {list.name.toLowerCase()}
        </h2>
        <p className="text-[13px] text-muted">
          {nothing
            ? "Nothing to review. New values from campaign forms and possible duplicates show here."
            : "Values added from campaign forms, and values that may mean the same thing."}
        </p>
      </div>
      {message && (
        <p role="status" className="text-sm font-medium text-brand">
          {message}
        </p>
      )}

      {review.pending.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">
            New from forms <span className="font-normal text-muted">({review.pending.length})</span>
          </h3>
          <ul className="divide-y divide-line-soft rounded-lg border border-line">
            {review.pending.map((p) => (
              <PendingRow
                key={p.id}
                value={p}
                others={active.filter((i) => i.id !== p.id)}
                onDone={setMessage}
              />
            ))}
          </ul>
        </div>
      )}

      {review.duplicates.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">
            Possible duplicates{" "}
            <span className="font-normal text-muted">({review.duplicates.length})</span>
          </h3>
          <ul className="divide-y divide-line-soft rounded-lg border border-line">
            {review.duplicates.map((d) => (
              <DuplicateRow key={`${d.a.id}-${d.b.id}`} pair={d} onDone={setMessage} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function PendingRow({
  value,
  others,
  onDone,
}: {
  value: PendingValue;
  others: ListView["items"];
  onDone: (message: string) => void;
}) {
  const [state, keep, pending] = useActionState(async () => {
    const result = await keepListValue(value.id);
    if (result.done) onDone(`${value.name}: ${result.done.toLowerCase()}`);
    return result;
  }, {} as ReviewActionState);

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-sm">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-ink">{value.name}</p>
        <p className="text-[13px] text-muted">
          Added by {value.added_by ?? "a removed user"},{" "}
          <LocalDateTime value={value.added_at} dateOnly />
          {" · "}
          {value.campaign_count === 0
            ? "not used yet"
            : `used on ${value.campaign_count} ${value.campaign_count === 1 ? "campaign" : "campaigns"}: ${value.campaigns.join(", ")}${value.campaign_count > value.campaigns.length ? "…" : ""}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <button
          type="button"
          onClick={() => startTransition(() => keep())}
          disabled={pending}
          aria-label={`Keep ${value.name}`}
          className={`${small} disabled:cursor-wait`}
        >
          <Check aria-hidden="true" className="size-4" />
          {pending ? "Keeping…" : "Keep"}
        </button>
        {others.length > 0 && (
          <FormDialogButton
            label="Merge into…"
            icon={GitMerge}
            buttonClassName={small}
            ariaLabel={`Merge ${value.name} into another value`}
            title={`Merge ${value.name}`}
            submitLabel="Merge"
            pendingLabel="Merging…"
            action={(prev, formData) => mergeListValue(value.id, prev, formData)}
            onDone={onDone}
          >
            {(s) => (
              <>
                <IntoSelect others={others} error={s.fieldErrors?.into_id} />
                <p className="text-[13px] text-muted">
                  <strong className="text-ink">{value.name}</strong>: {MERGE_NOTE}
                </p>
              </>
            )}
          </FormDialogButton>
        )}
      </div>
      {state.error && (
        <div className="w-full">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      )}
    </li>
  );
}

function IntoSelect({ others, error }: { others: ListView["items"]; error?: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        Keep this value instead
      </label>
      <Select
        id={id}
        name="into_id"
        defaultValue=""
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="" disabled>
          Choose a value
        </option>
        {others.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

function DuplicateRow({
  pair,
  onDone,
}: {
  pair: PossibleDuplicate;
  onDone: (message: string) => void;
}) {
  const [state, distinct, pending] = useActionState(async () => {
    const result = await markListValuesDistinct(pair.a.id, pair.b.id);
    if (result.done) onDone(`${pair.a.name} and ${pair.b.name}: ${result.done.toLowerCase()}`);
    return result;
  }, {} as ReviewActionState);
  const name = useId();

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-sm">
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-ink">
          {pair.a.name} <span className="font-normal text-muted">and</span> {pair.b.name}
        </p>
        <p className="text-[13px] text-muted">{REASON[pair.reason] ?? "Similar names"}</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <FormDialogButton
          label="Merge…"
          icon={GitMerge}
          buttonClassName={small}
          ariaLabel={`Merge ${pair.a.name} and ${pair.b.name}`}
          title={`Merge ${pair.a.name} and ${pair.b.name}`}
          submitLabel="Merge"
          pendingLabel="Merging…"
          action={(prev, formData) => {
            const into = String(formData.get("into_id") ?? "");
            formData.set("from_id", into === pair.a.id ? pair.b.id : pair.a.id);
            return mergeListValue(pair.a.id, prev, formData);
          }}
          onDone={onDone}
        >
          {(s) => (
            <>
              <fieldset className="space-y-2">
                <legend className="mb-1.5 text-sm font-medium text-ink">Which one to keep?</legend>
                {[pair.a, pair.b].map((v) => (
                  <label
                    key={v.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40"
                  >
                    <input
                      type="radio"
                      name="into_id"
                      value={v.id}
                      aria-describedby={`${name}-note`}
                      className="accent-brand"
                    />
                    <span className="font-medium text-ink">Keep {v.name}</span>
                  </label>
                ))}
                <FieldError id={`${name}-error`} error={s.fieldErrors?.into_id} />
              </fieldset>
              <p id={`${name}-note`} className="text-[13px] text-muted">
                The other one is merged into it. {MERGE_NOTE}
              </p>
            </>
          )}
        </FormDialogButton>
        <button
          type="button"
          onClick={() => startTransition(() => distinct())}
          disabled={pending}
          aria-label={`${pair.a.name} and ${pair.b.name} are not the same`}
          className={`${small} disabled:cursor-wait`}
        >
          <X aria-hidden="true" className="size-4" />
          {pending ? "Saving…" : "Not the same"}
        </button>
      </div>
      {state.error && (
        <div className="w-full">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      )}
    </li>
  );
}
