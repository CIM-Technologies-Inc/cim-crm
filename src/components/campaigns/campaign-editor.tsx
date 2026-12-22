"use client";

// The campaign form (migration 23). One form for the whole campaign: details; channels,
// industries and regions; budget; expected results. A Save bar appears once something is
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
import { Select, controlClass } from "@/components/ui/select";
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

  // Tell the header's buttons about unsaved changes, and ask before leaving the page.
  const { setDirty: setPageDirty } = page;
  useEffect(() => {
    setPageDirty(dirty);
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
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
      className="space-y-8"
    >
      <input type="hidden" name="version" value={campaign.updated_at} />
      <input type="hidden" name="lists" value="1" />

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
        Required before you submit. You can save a draft at any time: only the campaign name is
        needed for that.
      </p>

      <Section title="Details">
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field {...field("brand_id", "Brand")}>
            {(p) => (
              <ChoiceSelect
                {...p}
                choices={options.brands}
                current={campaign.brand}
                placeholder="Choose a brand"
              />
            )}
          </Field>
          <Field
            {...field(
              "campaign_type_id",
              "Campaign type",
              options.campaignTypes.length === 0 && !campaign.campaign_type
                ? "Optional. No campaign types yet: they are added on Settings & Lists."
                : "Optional.",
            )}
          >
            {(p) => (
              <ChoiceSelect
                {...p}
                choices={options.campaignTypes}
                current={campaign.campaign_type}
                placeholder="No type"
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
        <div className="grid gap-4 sm:grid-cols-2">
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
        <Field {...field("objective", "Objective", "What the campaign should achieve.")}>
          {(p) => (
            <CountedTextarea {...p} rows={3} maxLength={2000} defaultValue={campaign.objective} />
          )}
        </Field>
        <Field
          {...field(
            "target_audience",
            "Target audience",
            "Who the campaign is for. Tick the industries and regions below as well.",
          )}
        >
          {(p) => (
            <CountedTextarea
              {...p}
              rows={2}
              maxLength={1000}
              defaultValue={campaign.target_audience}
            />
          )}
        </Field>
      </Section>

      <Section title="Channels, industries and regions">
        <Checkboxes
          {...field("channel_ids", "Channels", "Tick at least one.")}
          choices={options.channels}
          selected={campaign.channels}
        />
        <Checkboxes
          {...field("industry_ids", "Industries", "Optional.")}
          choices={options.industries}
          selected={campaign.industries}
        />
        <Checkboxes
          {...field("region_ids", "Regions", "Optional.")}
          choices={options.regions}
          selected={campaign.regions}
        />
      </Section>

      {campaign.budget_visible && (
        <Section title="Budget">
          {needsBudget ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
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
              <span className="font-semibold tabular-nums">
                {formatMoney(campaign.budget_amount, campaign.currency?.code)}
              </span>
              <span className="block text-muted">
                {campaign.status === "approved"
                  ? "The budget can't change after the campaign is approved."
                  : "Your role can see this budget but not change it."}
              </span>
            </p>
          )}
        </Section>
      )}

      <Section title="Expected results">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
        </div>
        <div className="sm:max-w-sm">
          <Field
            {...field(
              "target_revenue",
              "Revenue",
              campaign.currency?.code ? `In ${campaign.currency.code}.` : undefined,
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
      </Section>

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
const textareaClass = `${controlClass} h-auto py-2 leading-relaxed`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2
        id={id}
        className="border-b border-line pb-2 font-heading text-base font-semibold text-ink"
      >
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

/** Tick boxes for one list. A ticked item that has since been retired stays, marked. */
function Checkboxes({
  label,
  name,
  hint,
  error,
  mark,
  choices,
  selected,
}: {
  label: string;
  name: string;
  hint?: string;
  error?: string;
  mark: Mark;
  choices: Choice[];
  selected: NamedItem[];
}) {
  const id = campaignFieldId(name);
  const ticked = new Set(selected.map((s) => s.id));
  const retired = selected.filter((s) => !choices.some((c) => c.id === s.id));
  const all = [...choices, ...retired.map((r) => ({ ...r, code: null, retired: true }))];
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
      {all.length === 0 ? (
        <p className="text-sm text-muted">No items yet. They are added on Settings &amp; Lists.</p>
      ) : (
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {all.map((c) => (
            <label
              key={c.id}
              className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-1 text-sm text-ink hover:bg-surface sm:min-h-8"
            >
              <input
                type="checkbox"
                name={name}
                value={c.id}
                defaultChecked={ticked.has(c.id)}
                className="size-4 shrink-0 accent-brand"
              />
              <span>
                {c.name}
                {"retired" in c && <span className="text-muted"> (retired)</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      <FieldError id={`${id}-error`} error={error} />
    </fieldset>
  );
}
