"use client";

// The campaign form (migration 23). One form for the whole campaign, in boxes laid out like
// the read-only view: details; budget and expected results; objective and audience beside
// the channels, industries and regions (picked as tags, so long lists stay short). A Save bar appears once something is
// changed. The save sends the version the page read, so someone else's newer change is
// never overwritten. Only the fields this person may change are on the form: the budget is
// left out for people who cannot set it, and the owner for people who cannot choose one.
//
// Form handling: a red asterisk marks the fields needed before submitting (only the name is
// needed to save a draft). Formats are checked when the person leaves a field, not while
// they type. A failed save lists the problems at the top, with links to the fields, and
// moves the focus there. Leaving the page with unsaved changes asks first. The server and
// the database check everything again.
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from "react";

import { saveCampaign, type CampaignActionState } from "@/app/(app)/campaigns/actions";
import { FieldError, FormMessage, RequiredMark } from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { X } from "lucide-react";

import { Select, controlClass } from "@/components/ui/select";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import type { CampaignDetail, CampaignOptions, Choice, NamedItem } from "@/lib/campaigns/campaigns";
import {
  FIELD_LABEL,
  campaignFieldId,
  focusCampaignField,
  formatMoney,
  missingForSubmit,
  submitRequiredFields,
} from "@/lib/campaigns/format";

import { useCampaignPageState } from "./campaign-page-state";
import { SingleValuePicker, ValueSearch } from "./list-value-picker";

export function CampaignEditor({
  campaign,
  options,
  owners,
}: {
  campaign: CampaignDetail;
  options: CampaignOptions;
  /** People who can own a campaign; empty when this person cannot change the owner. */
  owners: NamedItem[];
}) {
  const [state, action, pending] = useActionState(
    (prev: CampaignActionState, formData: FormData) => saveCampaign(campaign.id, prev, formData),
    {},
  );
  // A new key shows the form fresh: after a save (new version) or on Discard.
  const [discards, setDiscards] = useState(0);

  return (
    <CampaignForm
      key={`${campaign.updated_at}-${discards}`}
      campaign={campaign}
      options={options}
      owners={owners}
      state={state}
      action={action}
      pending={pending}
      onDiscard={() => setDiscards((n) => n + 1)}
    />
  );
}

// ---------------------------------------------------------------------------------------
// Checks done in the browser when a field is left (the server repeats them).
// ---------------------------------------------------------------------------------------
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const COUNT = /^\d{1,10}$/;
const MONEY_FIELDS = new Set(["budget_amount", "target_revenue"]);
const COUNT_FIELDS = new Set(["target_leads", "target_mqls", "target_sqls", "target_won_deals"]);

function checkField(form: HTMLFormElement, name: string): string | undefined {
  const value = (n: string) =>
    String((form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "").trim();
  const v = value(name).replace(/[,\s]/g, "");
  if (name === "name" && !value("name")) return "Enter a campaign name.";
  if (MONEY_FIELDS.has(name) && v && !MONEY.test(v)) {
    return "Enter an amount, with up to 2 decimals (for example 50000 or 50,000.50).";
  }
  if (COUNT_FIELDS.has(name) && v && (!COUNT.test(v) || Number(v) > 1_000_000_000)) {
    return "Enter a whole number from 0 to 1,000,000,000.";
  }
  if (name === "end_date") {
    const start = value("start_date");
    const end = value("end_date");
    if (start && end && end < start) return "The end date can't be before the start date.";
  }
  return undefined;
}

const CHECKED_FIELDS = ["name", "end_date", ...MONEY_FIELDS, ...COUNT_FIELDS];

// ---------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------
function CampaignForm({
  campaign,
  options,
  owners,
  state,
  action,
  pending,
  onDiscard,
}: {
  campaign: CampaignDetail;
  options: CampaignOptions;
  owners: NamedItem[];
  state: CampaignActionState;
  action: (formData: FormData) => void;
  pending: boolean;
  onDiscard: () => void;
}) {
  const page = useCampaignPageState();
  const [dirty, setDirty] = useState(false);
  const [checks, setChecks] = useState<Record<string, string>>({});
  // Counts tries to save that the browser stopped, so the summary takes the focus each time.
  const [blocked, setBlocked] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);

  // A result from before this form was shown (such as before Discard) is not repeated.
  const [stateAtStart] = useState(state);
  const fresh = state !== stateAtStart;
  const serverError = fresh ? state.error : undefined;
  const serverFields = fresh ? (state.fieldErrors ?? {}) : {};

  const needsBudget = campaign.can.set_budget;
  const required = new Set(submitRequiredFields(needsBudget));
  const missing = new Set(
    campaign.status === "draft" && page.showMissing ? missingForSubmit(campaign, needsBudget) : [],
  );
  const err = (name: string): string | undefined =>
    checks[name] ??
    serverFields[name] ??
    (missing.has(name) ? "Required before you submit." : undefined);

  // Tell the header's buttons about unsaved changes. Leaving the page asks first
  // (<UnsavedChangesGuard> below).
  const { setDirty: setPageDirty } = page;
  useEffect(() => {
    setPageDirty(dirty);
  }, [dirty, setPageDirty]);
  useEffect(() => () => setPageDirty(false), [setPageDirty]);

  // After a failed save, move the focus to the list of problems.
  const problems = Object.entries({ ...serverFields, ...checks });
  const showSummary = Boolean(serverError) || (blocked > 0 && problems.length > 0);
  useEffect(() => {
    if (serverError || blocked > 0) summaryRef.current?.focus();
  }, [serverError, state, blocked]);

  function onBlur(e: FocusEvent<HTMLFormElement>) {
    const target = e.target as unknown as HTMLInputElement;
    if (!CHECKED_FIELDS.includes(target.name)) return;
    const names = target.name === "start_date" ? ["end_date"] : [target.name];
    // Check now, while the event still points at the form; React clears it afterwards.
    const results = names.map((n) => [n, checkField(e.currentTarget, n)] as const);
    setChecks((prev) => {
      const next = { ...prev };
      for (const [n, message] of results) {
        if (message) next[n] = message;
        else delete next[n];
      }
      return next;
    });
  }

  function onChange(e: FormEvent<HTMLFormElement>) {
    setDirty(true);
    // Clear a field's message as soon as it is fixed (new messages wait for blur).
    const name = (e.target as unknown as HTMLInputElement).name;
    const n = name === "start_date" ? "end_date" : name;
    if (checks[n] && !checkField(e.currentTarget, n)) {
      setChecks((prev) => {
        const next = { ...prev };
        delete next[n];
        return next;
      });
    }
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const found: Record<string, string> = {};
    for (const n of CHECKED_FIELDS) {
      const message = checkField(e.currentTarget, n);
      if (message) found[n] = message;
    }
    setChecks(found);
    if (Object.keys(found).length > 0) {
      e.preventDefault();
      setBlocked((n) => n + 1);
    }
  }

  // A new campaign's currency starts on the Philippine peso when there is one.
  const defaultCurrency =
    campaign.currency?.id ?? options.currencies.find((c) => c.code === "PHP")?.id ?? "";

  const field = (name: string, label: string, hint?: string) => ({
    name,
    label,
    hint,
    error: err(name),
    mark: name === "name" ? ("save" as const) : required.has(name) ? ("submit" as const) : null,
  });

  return (
    <form
      action={action}
      noValidate
      onChange={onChange}
      onBlur={onBlur}
      onSubmit={onSubmit}
      className="space-y-4"
    >
      <input type="hidden" name="version" value={campaign.updated_at} />
      <input type="hidden" name="lists" value="1" />
      <UnsavedChangesGuard dirty={dirty} />

      {!dirty && !serverError && state.done && (
        <FormMessage tone="success">{state.done}</FormMessage>
      )}

      {showSummary && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby="campaign-summary-title"
          className="space-y-2 rounded-lg border-l-4 border-danger bg-danger-soft px-4 py-3 text-sm text-danger-ink focus:outline-2 focus:outline-offset-2 focus:outline-danger"
        >
          <p id="campaign-summary-title" className="font-semibold">
            {problems.length > 0 ? "Not saved. Fix these, then save again:" : serverError}
          </p>
          {problems.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {problems.map(([name, message]) => (
                <li key={name}>
                  <a
                    href={`#${campaignFieldId(name)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      focusCampaignField(name);
                    }}
                    className="font-medium text-danger-ink underline underline-offset-2"
                  >
                    {FIELD_LABEL[name] ?? name}
                  </a>
                  : {message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="text-[13px] text-muted">
        <span aria-hidden="true" className="font-semibold text-danger">
          *
        </span>{" "}
        Needed to submit. Only the name is needed to save a draft.
      </p>

      <Card title="Details">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={owners.length > 0 ? "lg:col-span-2" : "lg:col-span-3"}>
            <Field {...field("name", "Campaign name")}>
              {(p) => (
                <input
                  {...p}
                  defaultValue={campaign.name}
                  maxLength={200}
                  required
                  className={controlClass}
                />
              )}
            </Field>
          </div>
          {owners.length > 0 && (
            <Field {...field("owner_id", "Owner")}>
              {(p) => (
                <ChoiceSelect
                  {...p}
                  choices={owners.map((o) => ({ ...o, code: null }))}
                  current={campaign.owner}
                  placeholder="Choose an owner"
                  required
                />
              )}
            </Field>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field {...field("brand_id", "Brand")}>
            {(p) => (
              <SingleValuePicker
                id={p.id}
                name={p.name}
                listKey="brands"
                noun="brand"
                choices={options.brands}
                current={campaign.brand}
                placeholder="Type to find or add a brand"
                describedBy={p["aria-describedby"]}
                invalid={p["aria-invalid"]}
                onChanged={() => setDirty(true)}
              />
            )}
          </Field>
          <Field {...field("campaign_type_id", "Campaign type")}>
            {(p) => (
              <SingleValuePicker
                id={p.id}
                name={p.name}
                listKey="campaign_types"
                noun="campaign type"
                choices={options.campaignTypes}
                current={campaign.campaign_type}
                placeholder="Type to find or add a type"
                describedBy={p["aria-describedby"]}
                invalid={p["aria-invalid"]}
                onChanged={() => setDirty(true)}
              />
            )}
          </Field>
          <Field {...field("start_date", "Start date")}>
            {(p) => (
              <input
                {...p}
                type="date"
                defaultValue={campaign.start_date ?? ""}
                className={controlClass}
              />
            )}
          </Field>
          <Field {...field("end_date", "End date")}>
            {(p) => (
              <input
                {...p}
                type="date"
                defaultValue={campaign.end_date ?? ""}
                className={controlClass}
              />
            )}
          </Field>
        </div>
      </Card>

      <Card title={campaign.budget_visible ? "Budget and expected results" : "Expected results"}>
        {campaign.budget_visible &&
          (needsBudget ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              <Field {...field("budget_amount", "Budget amount")}>
                {(p) => (
                  <input
                    {...p}
                    inputMode="decimal"
                    autoComplete="off"
                    defaultValue={campaign.budget_amount ?? ""}
                    placeholder="0.00"
                    className={`${controlClass} tabular-nums`}
                  />
                )}
              </Field>
              <Field {...field("currency_id", "Currency")}>
                {(p) => (
                  <ChoiceSelect
                    {...p}
                    choices={options.currencies}
                    current={campaign.currency}
                    defaultId={defaultCurrency}
                    placeholder="Choose a currency"
                  />
                )}
              </Field>
            </div>
          ) : (
            <p className="text-sm text-ink">
              <span className="text-[13px] text-muted">Budget </span>
              <span className="font-semibold tabular-nums">
                {formatMoney(campaign.budget_amount, campaign.currency?.code)}
              </span>
              <span className="block text-[13px] text-muted">
                {campaign.status === "approved"
                  ? "The budget can't change after the campaign is approved."
                  : "Your role can see this budget but not change it."}
              </span>
            </p>
          ))}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {(
            [
              ["target_leads", "Leads", campaign.target_leads],
              ["target_mqls", "MQLs", campaign.target_mqls],
              ["target_sqls", "SQLs", campaign.target_sqls],
              ["target_won_deals", "Won deals", campaign.target_won_deals],
            ] as const
          ).map(([name, label, value]) => (
            <Field key={name} {...field(name, label)}>
              {(p) => (
                <input
                  {...p}
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={value ?? ""}
                  className={`${controlClass} tabular-nums`}
                />
              )}
            </Field>
          ))}
          <Field
            {...field(
              "target_revenue",
              campaign.currency?.code ? `Revenue (${campaign.currency.code})` : "Revenue",
            )}
          >
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                autoComplete="off"
                defaultValue={campaign.target_revenue ?? ""}
                placeholder="0.00"
                className={`${controlClass} tabular-nums`}
              />
            )}
          </Field>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Objective and audience">
          <Field {...field("objective", "Objective")}>
            {(p) => (
              <CountedTextarea {...p} rows={6} maxLength={2000} defaultValue={campaign.objective} />
            )}
          </Field>
          <Field {...field("target_audience", "Target audience")}>
            {(p) => (
              <CountedTextarea
                {...p}
                rows={4}
                maxLength={1000}
                defaultValue={campaign.target_audience}
              />
            )}
          </Field>
        </Card>
        <Card title="Channels, industries and regions">
          <ChipPicker
            {...field("channel_ids", "Channels")}
            listKey="channels"
            noun="channel"
            choices={options.channels}
            selected={campaign.channels}
            onChanged={() => setDirty(true)}
          />
          <ChipPicker
            {...field("industry_ids", "Industries")}
            listKey="industries"
            noun="industry"
            choices={options.industries}
            selected={campaign.industries}
            onChanged={() => setDirty(true)}
          />
          <ChipPicker
            {...field("region_ids", "Regions")}
            listKey="regions"
            noun="region"
            choices={options.regions}
            selected={campaign.regions}
            onChanged={() => setDirty(true)}
          />
        </Card>
      </div>

      {(dirty || serverError) && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-brand/40 bg-card/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur lg:-mx-8 lg:px-8">
          <p className="min-w-0 flex-1 text-sm font-medium text-ink">
            {serverError ? (
              <span className="text-danger-ink">Not saved. See the list at the top.</span>
            ) : (
              "Unsaved changes"
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onDiscard}
              disabled={pending}
              className={buttonClass.secondary}
            >
              Discard
            </button>
            <button
              id="campaign-save"
              type="submit"
              disabled={pending}
              className={buttonClass.primary}
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------
// h-auto at every width: the shared control style fixes the height of one-line inputs.
const textareaClass = `${controlClass} h-auto sm:h-auto resize-y py-2 leading-relaxed`;

/** A box with a small heading, like the read-only view's boxes. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-4 rounded-lg border border-line p-4 sm:p-5">
      <h2 id={id} className="font-heading text-sm font-semibold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface ControlProps {
  id: string;
  name: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

type Mark = "save" | "submit" | null;

function Label({ htmlFor, label, mark }: { htmlFor?: string; label: string; mark: Mark }) {
  const content = (
    <>
      {label}
      {mark && <RequiredMark text={mark === "save" ? "required" : "required before submitting"} />}
    </>
  );
  return htmlFor ? (
    <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
      {content}
    </label>
  ) : (
    <legend className="text-sm font-medium text-ink">{content}</legend>
  );
}

function Field({
  label,
  name,
  error,
  hint,
  mark,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  mark: Mark;
  children: (props: ControlProps) => ReactNode;
}) {
  const id = campaignFieldId(name);
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} label={label} mark={mark} />
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      {children({
        id,
        name,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy || undefined,
      })}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

/** A text box that shows how many characters are left once the limit is close. */
function CountedTextarea({
  defaultValue,
  maxLength,
  rows,
  ...props
}: ControlProps & { defaultValue: string | null; maxLength: number; rows: number }) {
  const [length, setLength] = useState((defaultValue ?? "").length);
  const near = length >= maxLength * 0.8;
  const countId = `${props.id}-count`;
  return (
    <>
      <textarea
        {...props}
        rows={rows}
        maxLength={maxLength}
        defaultValue={defaultValue ?? ""}
        onInput={(e) => setLength(e.currentTarget.value.length)}
        aria-describedby={
          [props["aria-describedby"], near ? countId : null].filter(Boolean).join(" ") || undefined
        }
        className={textareaClass}
      />
      {near && (
        <p id={countId} className="text-right text-[13px] text-muted tabular-nums">
          {maxLength - length} of {maxLength} characters left
        </p>
      )}
    </>
  );
}

/** A dropdown of active items, plus the current one if it has since been retired. */
function ChoiceSelect({
  choices,
  current,
  defaultId,
  placeholder,
  required,
  ...props
}: ControlProps & {
  choices: Choice[];
  current: NamedItem | null;
  defaultId?: string;
  placeholder: string;
  required?: boolean;
}) {
  const retired = current && !choices.some((c) => c.id === current.id) ? current : null;
  return (
    <Select {...props} defaultValue={defaultId ?? current?.id ?? ""} required={required}>
      <option value="" disabled={required}>
        {placeholder}
      </option>
      {retired && <option value={retired.id}>{retired.name} (retired)</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.code ? `${c.name} (${c.code})` : c.name}
        </option>
      ))}
    </Select>
  );
}

/**
 * Picks items from one list: the chosen ones show as tags with a remove button, and a
 * search box adds more, or adds a new value (migration 30). Short, however long the list. A
 * chosen item that has since been retired stays, marked; it can be removed but not added
 * again.
 */
function ChipPicker({
  label,
  name,
  listKey,
  noun,
  hint,
  error,
  mark,
  choices,
  selected,
  onChanged,
}: {
  label: string;
  name: string;
  listKey: string;
  noun: string;
  hint?: string;
  error?: string;
  mark: Mark;
  choices: Choice[];
  selected: NamedItem[];
  /** Removing a tag changes no form control the form can see, so it says so here. */
  onChanged: () => void;
}) {
  const id = campaignFieldId(name);
  const [picked, setPicked] = useState(() => selected.map((s) => s.id));
  const [allChoices, setAllChoices] = useState(choices);
  const names = new Map<string, { name: string; retired: boolean }>([
    ...selected.map((s) => [s.id, { name: s.name, retired: true }] as const),
    ...allChoices.map((c) => [c.id, { name: c.name, retired: false }] as const),
  ]);
  const left = allChoices.filter((c) => !picked.includes(c.id));
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <fieldset
      id={id}
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
      className={`space-y-2 ${error ? "rounded-lg border border-danger p-3" : ""}`}
    >
      <Label label={label} mark={mark} />
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      {picked.map((itemId) => (
        <input key={itemId} type="hidden" name={name} value={itemId} />
      ))}
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {picked.map((itemId) => {
            const item = names.get(itemId);
            return (
              <li
                key={itemId}
                className="inline-flex items-center gap-0.5 rounded-full bg-brand-soft py-0.5 pl-2.5 pr-1 text-[13px] text-ink"
              >
                {item?.name}
                {item?.retired && <span className="text-muted"> (retired)</span>}
                <button
                  type="button"
                  onClick={() => {
                    setPicked((p) => p.filter((x) => x !== itemId));
                    onChanged();
                  }}
                  className="ml-0.5 inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-brand/15 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
                >
                  <X aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">Remove {item?.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ValueSearch
        listKey={listKey}
        noun={noun}
        choices={left}
        placeholder={picked.length > 0 ? `Add another ${noun}…` : `Type to find or add a ${noun}`}
        onPick={(item) => {
          setPicked((p) => (p.includes(item.id) ? p : [...p, item.id]));
          onChanged();
        }}
        onAdded={(c) =>
          setAllChoices((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]))
        }
      />
      <FieldError id={`${id}-error`} error={error} />
    </fieldset>
  );
}
