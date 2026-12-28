"use client";

// The Spend tab (migration 28): the budget against what is committed and actually spent,
// with the 90% alert, and the list of costs. People who can set the campaign's budget add
// costs, mark committed costs as paid and void mistakes while the campaign is approved;
// get_campaign's can.record_spend says so, and the actions and the database check again.
import { useId, useState, type ReactNode } from "react";
import { BadgeCheck, Ban, Plus } from "lucide-react";

import { addExpense, markExpensePaid, voidExpense } from "@/app/(app)/campaigns/actions";
import { FieldError, RequiredLegend, RequiredMark } from "@/components/forms/form-fields";
import { Select } from "@/components/ui/select";
import { buttonClass } from "@/components/ui/button";
import { LocalDateTime } from "@/components/ui/local-date-time";
import type {
  CampaignDetail,
  CampaignExpense,
  CampaignSpend as Spend,
  Choice,
} from "@/lib/campaigns/campaigns";
import {
  SPEND_ALERT_AT,
  formatDate,
  formatMoney,
  spendLevel,
  todayInManila,
} from "@/lib/campaigns/format";

import { FormDialogButton, InputField, TextAreaField } from "./campaign-actions";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-2.5 text-[13px]`;

export function CampaignSpend({
  campaign,
  spend,
  categories,
}: {
  campaign: CampaignDetail;
  spend: Spend;
  categories: Choice[];
}) {
  const [message, setMessage] = useState<string | null>(null);
  const currency = campaign.currency?.code ?? null;
  const canRecord = campaign.can.record_spend;
  const live = spend.expenses.filter((e) => !e.voided_at);

  return (
    <div className="space-y-5">
      <Summary campaign={campaign} spend={spend} />

      <section aria-labelledby="costs-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="costs-heading" className="font-heading text-base font-semibold text-ink">
            Costs{" "}
            <span className="text-sm font-normal text-muted">
              ({live.length}
              {live.length !== spend.expenses.length &&
                `, ${spend.expenses.length - live.length} voided`}
              )
            </span>
          </h2>
          {canRecord && (
            <AddCost
              campaign={campaign}
              categories={categories}
              currency={currency}
              onDone={setMessage}
            />
          )}
        </div>
        {message && (
          <p role="status" className="text-sm font-medium text-brand">
            {message}
          </p>
        )}
        {!canRecord && <WhyNoChanges campaign={campaign} />}
        {spend.expenses.length === 0 ? (
          <p className="border-y border-line py-4 text-sm text-muted">No costs recorded yet.</p>
        ) : (
          <CostList
            expenses={spend.expenses}
            currency={currency}
            canRecord={canRecord}
            onDone={setMessage}
          />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Budget, committed, actual and remaining, with a bar and the alert.
// ---------------------------------------------------------------------------------------
function Summary({ campaign, spend }: { campaign: CampaignDetail; spend: Spend }) {
  const currency = campaign.currency?.code ?? null;
  const budget = campaign.budget_amount === null ? null : Number(campaign.budget_amount);
  const committed = Number(spend.committed);
  const actual = Number(spend.actual);
  const used = committed + actual;
  const level = spendLevel(budget, used);
  const remaining = budget === null ? null : budget - used;
  const pct = (n: number) => (budget && budget > 0 ? Math.min(100, (n / budget) * 100) : 0);

  return (
    <section aria-label="Spend against budget" className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Budget" value={budget === null ? null : formatMoney(budget, currency)} />
        <Figure
          label="Committed"
          value={formatMoney(committed, currency)}
          hint="Agreed, not yet paid"
        />
        <Figure label="Actual" value={formatMoney(actual, currency)} hint="Paid or invoiced" />
        <Figure
          label={remaining !== null && remaining < 0 ? "Over budget by" : "Remaining"}
          value={remaining === null ? null : formatMoney(Math.abs(remaining), currency)}
          tone={remaining !== null && remaining < 0 ? "danger" : undefined}
        />
      </dl>
      {budget !== null && budget > 0 && (
        <div className="space-y-1.5">
          <div
            className="relative h-2.5 overflow-hidden rounded-full bg-surface"
            role="img"
            aria-label={`${Math.round((used / budget) * 100)}% of the budget used: ${formatMoney(actual, currency)} actual and ${formatMoney(committed, currency)} committed`}
          >
            <div
              className={`absolute inset-y-0 left-0 ${level === "over" ? "bg-danger" : level === "near" ? "bg-status-warn" : "bg-brand"}`}
              style={{ width: `${pct(actual)}%` }}
            />
            <div
              className={`absolute inset-y-0 opacity-40 ${level === "over" ? "bg-danger" : level === "near" ? "bg-status-warn" : "bg-brand"}`}
              style={{ left: `${pct(actual)}%`, width: `${Math.max(0, pct(used) - pct(actual))}%` }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-y-0 w-px bg-ink/40"
              style={{ left: `${SPEND_ALERT_AT * 100}%` }}
            />
          </div>
          <p className="flex flex-wrap justify-between gap-x-4 text-[13px] text-muted">
            <span>
              {Math.round((used / budget) * 100)}% used{" "}
              <span className="text-muted">(dark: actual, light: committed)</span>
            </span>
            <span>The line marks 90%</span>
          </p>
        </div>
      )}
    </section>
  );
}

function Figure({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | null;
  hint?: string;
  tone?: "danger";
}) {
  return (
    <div className="rounded-lg border border-line p-3">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd
        className={`font-heading text-lg font-semibold tabular-nums ${tone === "danger" ? "text-danger" : "text-ink"}`}
      >
        {value ?? <span className="text-base font-normal text-muted">Not set</span>}
      </dd>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function WhyNoChanges({ campaign }: { campaign: CampaignDetail }) {
  const text =
    campaign.status === "draft" || campaign.status === "pending_approval"
      ? "Costs can be recorded once the campaign is approved."
      : campaign.status === "closed"
        ? "This campaign is closed. Its costs can't change."
        : campaign.status === "cancelled"
          ? "This campaign is cancelled. Its costs can't change."
          : "Your role can see this campaign's costs but not record them.";
  return <p className="text-[13px] text-muted">{text}</p>;
}

// ---------------------------------------------------------------------------------------
// The costs: a table on wide screens, a list on phones.
// ---------------------------------------------------------------------------------------
function CostList({
  expenses,
  currency,
  canRecord,
  onDone,
}: {
  expenses: CampaignExpense[];
  currency: string | null;
  canRecord: boolean;
  onDone: (message: string) => void;
}) {
  return (
    <>
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {expenses.map((e) => (
          <li
            key={e.id}
            className={`space-y-1 px-1 py-3 text-sm ${e.voided_at ? "text-muted" : ""}`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 font-medium text-ink">{e.description}</p>
              <Amount expense={e} currency={currency} />
            </div>
            <p className="text-[13px] text-muted">
              {formatDate(e.spent_on)} · {e.category} · <Kind expense={e} />
            </p>
            <Voided expense={e} />
            {canRecord && !e.voided_at && (
              <RowActions expense={e} currency={currency} onDone={onDone} />
            )}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Costs</caption>
          <thead className="text-xs text-muted">
            <tr>
              <Th>Date</Th>
              <Th>Category</Th>
              <Th className="w-[34%]">Description</Th>
              <Th>Kind</Th>
              <Th className="text-right">Amount</Th>
              {canRecord && (
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              )}
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id} className={e.voided_at ? "text-muted" : "text-ink"}>
                <Td className="whitespace-nowrap">{formatDate(e.spent_on)}</Td>
                <Td>{e.category}</Td>
                <Td>
                  <p className={e.voided_at ? "" : "text-ink"}>{e.description}</p>
                  <p className="text-xs text-muted">
                    Recorded by {e.recorded_by ?? "a removed user"},{" "}
                    <LocalDateTime value={e.recorded_at} dateOnly />
                  </p>
                  <Voided expense={e} />
                </Td>
                <Td className="whitespace-nowrap">
                  <Kind expense={e} />
                </Td>
                <Td className="whitespace-nowrap text-right">
                  <Amount expense={e} currency={currency} />
                </Td>
                {canRecord && (
                  <Td className="whitespace-nowrap text-right">
                    {!e.voided_at && <RowActions expense={e} currency={currency} onDone={onDone} />}
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Kind({ expense }: { expense: CampaignExpense }) {
  if (expense.voided_at) return <span>Voided</span>;
  return (
    <span>
      {expense.kind === "actual" ? (expense.paid_at ? "Actual (paid)" : "Actual") : "Committed"}
    </span>
  );
}

function Amount({ expense, currency }: { expense: CampaignExpense; currency: string | null }) {
  return (
    <span className={`tabular-nums ${expense.voided_at ? "line-through" : "font-medium text-ink"}`}>
      {expense.voided_at && <span className="sr-only">Voided, not counted: </span>}
      {formatMoney(expense.amount, currency)}
    </span>
  );
}

function Voided({ expense }: { expense: CampaignExpense }) {
  if (!expense.voided_at) return null;
  return (
    <p className="text-xs text-muted">
      Voided by {expense.voided_by ?? "a removed user"},{" "}
      <LocalDateTime value={expense.voided_at} dateOnly />. Reason: {expense.void_reason}
    </p>
  );
}

function RowActions({
  expense,
  currency,
  onDone,
}: {
  expense: CampaignExpense;
  currency: string | null;
  onDone: (message: string) => void;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {expense.kind === "committed" && (
        <FormDialogButton
          label="Mark as paid"
          icon={BadgeCheck}
          buttonClassName={small}
          ariaLabel={`Mark as paid: ${expense.description}`}
          title="Mark as paid"
          submitLabel="Mark as paid"
          pendingLabel="Saving…"
          action={(prev, formData) => markExpensePaid(expense.id, prev, formData)}
          onDone={onDone}
        >
          {(state) => (
            <>
              <p>
                <strong>{expense.description}</strong> becomes an actual cost. Committed:{" "}
                <span className="tabular-nums">{formatMoney(expense.amount, currency)}</span>.
              </p>
              <RequiredLegend />
              <InputField
                name="spent_on"
                label="Date paid"
                type="date"
                required
                defaultValue={todayInManila()}
                error={state.fieldErrors?.spent_on}
              />
              <InputField
                name="amount"
                label={`Amount paid${currency ? ` (${currency})` : ""}`}
                inputMode="decimal"
                hint="Leave empty if it's the committed amount."
                error={state.fieldErrors?.amount}
              />
            </>
          )}
        </FormDialogButton>
      )}
      <FormDialogButton
        label="Void"
        icon={Ban}
        buttonClassName={small}
        ariaLabel={`Void: ${expense.description}`}
        title="Void this cost?"
        submitLabel="Void cost"
        pendingLabel="Voiding…"
        danger
        action={(prev, formData) => voidExpense(expense.id, prev, formData)}
        onDone={onDone}
      >
        {(state) => (
          <>
            <p>
              <strong>{expense.description}</strong> (
              <span className="tabular-nums">{formatMoney(expense.amount, currency)}</span>) stays
              in the list, marked as voided, and stops counting against the budget. This can&apos;t
              be undone.
            </p>
            <TextAreaField
              name="reason"
              label="Reason"
              required
              hideMark
              error={state.fieldErrors?.reason}
            />
          </>
        )}
      </FormDialogButton>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Add a cost.
// ---------------------------------------------------------------------------------------
function AddCost({
  campaign,
  categories,
  currency,
  onDone,
}: {
  campaign: CampaignDetail;
  categories: Choice[];
  currency: string | null;
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label="Add cost"
      icon={Plus}
      primary
      wide
      title={`Add a cost to ${campaign.code}`}
      submitLabel="Add cost"
      pendingLabel="Adding…"
      action={(prev, formData) => addExpense(campaign.id, prev, formData)}
      onDone={onDone}
    >
      {(state) => (
        <>
          <RequiredLegend />
          <CategorySelect categories={categories} error={state.fieldErrors?.category_id} />
          <KindChoice error={state.fieldErrors?.kind} />
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField
              name="amount"
              label={`Amount${currency ? ` (${currency})` : ""}`}
              inputMode="decimal"
              required
              error={state.fieldErrors?.amount}
            />
            <InputField
              name="spent_on"
              label="Date"
              type="date"
              required
              defaultValue={todayInManila()}
              error={state.fieldErrors?.spent_on}
            />
          </div>
          <InputField
            name="description"
            label="Description"
            required
            maxLength={200}
            hint="What it was for, for example the supplier or the ad."
            error={state.fieldErrors?.description}
          />
        </>
      )}
    </FormDialogButton>
  );
}

function CategorySelect({ categories, error }: { categories: Choice[]; error?: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        Category
        <RequiredMark />
      </label>
      <Select
        id={id}
        name="category_id"
        defaultValue=""
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="" disabled>
          Choose a category
        </option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

function KindChoice({ error }: { error?: string }) {
  const id = useId();
  const choices = [
    ["actual", "Actual", "Paid or invoiced"],
    ["committed", "Committed", "Agreed but not yet paid, for example a signed quote"],
  ] as const;
  return (
    <fieldset
      className="space-y-1.5"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="mb-1.5 block text-sm font-medium text-ink">
        Committed or actual
        <RequiredMark />
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {choices.map(([value, label, hint]) => (
          <label
            key={value}
            className="flex cursor-pointer items-start gap-2 rounded-lg border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40"
          >
            <input
              type="radio"
              name="kind"
              value={value}
              defaultChecked={value === "actual"}
              className="mt-0.5 accent-brand"
            />
            <span>
              <span className="block font-medium text-ink">{label}</span>
              <span className="block text-[13px] text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </div>
      <FieldError id={`${id}-error`} error={error} />
    </fieldset>
  );
}

function Th({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <th scope="col" className={`border-b border-line px-3 py-2.5 font-medium ${className}`}>
      {children}
    </th>
  );
}

function Td({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <td className={`border-b border-line-soft px-3 py-2.5 align-top ${className}`}>{children}</td>
  );
}
