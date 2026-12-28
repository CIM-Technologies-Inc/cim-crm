"use client";

// The Results tab (migration 29): what the campaign got on each channel, typed in once a
// month from each platform's own reports. Totals and rates come from the database
// (get_campaign), so every screen shows the same numbers; cost per click and cost per lead
// only reach people who may see the budget. Editors, and the campaign's owner or creator,
// enter results while it is approved: can.record_results says so, and the action and the
// database check again.
import { useId, useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";

import { saveResults } from "@/app/(app)/campaigns/actions";
import { FieldError, RequiredLegend, RequiredMark } from "@/components/forms/form-fields";
import { Select } from "@/components/ui/select";
import { buttonClass } from "@/components/ui/button";
import type {
  CampaignDetail,
  CampaignResultRow,
  CampaignResults as Results,
} from "@/lib/campaigns/campaigns";
import {
  formatCount,
  formatMoney,
  formatMonth,
  formatRate,
  todayInManila,
} from "@/lib/campaigns/format";

import { FormDialogButton, InputField } from "./campaign-actions";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-2.5 text-[13px]`;

const FIGURES = [
  ["reach", "Reach", "Unique people reached"],
  ["impressions", "Impressions", "Times the content was shown"],
  ["clicks", "Clicks", "Clicks on links or ads"],
  ["engagements", "Engagements", "Likes, comments, shares, replies"],
  ["registrations", "Registrations", "Sign-ups, for webinars and seminars"],
] as const;

export function CampaignResults({
  campaign,
  results,
}: {
  campaign: CampaignDetail;
  results: Results;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const canRecord = campaign.can.record_results === true;

  return (
    <div className="space-y-5">
      <p className="text-[13px] text-muted">
        Each channel&apos;s figures, typed in once a month from the platform&apos;s own reports.
      </p>
      <Totals campaign={campaign} results={results} />

      {results.months > 1 && <ByChannel results={results} />}

      <section aria-labelledby="entries-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="entries-heading" className="font-heading text-base font-semibold text-ink">
            Monthly entries{" "}
            <span className="text-sm font-normal text-muted">({results.entries})</span>
          </h2>
          {canRecord && <ResultsDialog campaign={campaign} onDone={setMessage} />}
        </div>
        {message && (
          <p role="status" className="text-sm font-medium text-brand">
            {message}
          </p>
        )}
        {!canRecord && <WhyNoChanges campaign={campaign} />}
        {results.rows.length === 0 ? (
          <p className="border-y border-line py-4 text-sm text-muted">No results entered yet.</p>
        ) : (
          <Entries
            campaign={campaign}
            rows={results.rows}
            canRecord={canRecord}
            onDone={setMessage}
          />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Totals and rates.
// ---------------------------------------------------------------------------------------
function Totals({ campaign, results }: { campaign: CampaignDetail; results: Results }) {
  const t = results.totals;
  const currency = campaign.currency?.code ?? null;
  const closed = campaign.status === "closed";
  const none = results.entries === 0;
  const count = (n: number | null) => (none ? null : formatCount(n));
  const rate = (n: number | string | null) => (n === null ? null : formatRate(n));

  return (
    <section aria-label="Results so far" className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Figure label="Reach" value={count(t.reach)} hint="Added up across channels and months" />
        <Figure label="Impressions" value={count(t.impressions)} />
        <Figure label="Clicks" value={count(t.clicks)} />
        <Figure
          label="Engagement rate"
          value={rate(t.engagement_rate)}
          hint="Engagements ÷ reach"
        />
        <Figure
          label="Click-through rate"
          value={rate(t.click_through_rate)}
          hint="Clicks ÷ impressions"
        />
        {campaign.budget_visible && (
          <Figure
            label="Cost per click"
            value={t.cost_per_click === null ? null : formatMoney(t.cost_per_click, currency)}
            hint="Actual spend ÷ clicks"
          />
        )}
        {t.registrations !== null && t.registrations > 0 && (
          <Figure label="Registrations" value={formatCount(t.registrations)} />
        )}
        {closed && t.registration_to_lead_rate !== null && (
          <Figure
            label="Registration-to-lead rate"
            value={formatRate(t.registration_to_lead_rate)}
            hint="Actual leads ÷ registrations"
          />
        )}
        {closed && campaign.budget_visible && (
          <Figure
            label="Cost per lead"
            value={t.cost_per_lead === null ? null : formatMoney(t.cost_per_lead, currency)}
            hint="Actual spend ÷ actual leads"
          />
        )}
      </dl>
      {!none && (
        <p className="text-[13px] text-muted">
          A rate counts only the entries that have both of its figures. The engagement rate uses
          reach, as in the proposal, until Marketing confirms it.
        </p>
      )}
    </section>
  );
}

function Figure({ label, value, hint }: { label: string; value: string | null; hint?: string }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="font-heading text-lg font-semibold tabular-nums text-ink">
        {value ?? <span className="text-base font-normal text-muted">—</span>}
      </dd>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function WhyNoChanges({ campaign }: { campaign: CampaignDetail }) {
  const text =
    campaign.status === "draft" || campaign.status === "pending_approval"
      ? "Results can be entered once the campaign is approved."
      : campaign.status === "closed"
        ? "This campaign is closed. Its results can't change."
        : campaign.status === "cancelled"
          ? "This campaign is cancelled. Its results can't change."
          : "Your role can see this campaign's results but not enter them.";
  return <p className="text-[13px] text-muted">{text}</p>;
}

// ---------------------------------------------------------------------------------------
// Totals by channel (shown once there is more than one month).
// ---------------------------------------------------------------------------------------
function ByChannel({ results }: { results: Results }) {
  return (
    <section aria-labelledby="by-channel-heading" className="space-y-3">
      <h2 id="by-channel-heading" className="font-heading text-base font-semibold text-ink">
        By channel
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Totals by channel</caption>
          <thead className="text-xs text-muted">
            <tr>
              <Th>Channel</Th>
              <Th className="text-right">Reach</Th>
              <Th className="text-right">Impressions</Th>
              <Th className="text-right">Clicks</Th>
              <Th className="text-right">Engagement rate</Th>
              <Th className="text-right">Click-through rate</Th>
            </tr>
          </thead>
          <tbody>
            {results.by_channel.map((c) => (
              <tr key={c.channel} className="text-ink">
                <Td>{c.channel}</Td>
                <Num>{formatCount(c.reach)}</Num>
                <Num>{formatCount(c.impressions)}</Num>
                <Num>{formatCount(c.clicks)}</Num>
                <Num>{formatRate(c.engagement_rate)}</Num>
                <Num>{formatRate(c.click_through_rate)}</Num>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------
// The monthly entries: a table on wide screens, a list on phones.
// ---------------------------------------------------------------------------------------
function Entries({
  campaign,
  rows,
  canRecord,
  onDone,
}: {
  campaign: CampaignDetail;
  rows: CampaignResultRow[];
  canRecord: boolean;
  onDone: (message: string) => void;
}) {
  return (
    <>
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="space-y-1 px-1 py-3 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-medium text-ink">
                {r.channel} · {formatMonth(r.month)}
              </p>
              {canRecord && <ResultsDialog campaign={campaign} row={r} onDone={onDone} />}
            </div>
            <p className="text-[13px] text-muted">
              {FIGURES.filter(([key]) => r[key] !== null)
                .map(([key, label]) => `${label} ${formatCount(r[key])}`)
                .join(" · ")}
            </p>
            {(r.engagement_rate !== null || r.click_through_rate !== null) && (
              <p className="text-[13px] text-muted">
                {[
                  r.engagement_rate !== null && `Engagement rate ${formatRate(r.engagement_rate)}`,
                  r.click_through_rate !== null && `CTR ${formatRate(r.click_through_rate)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Monthly entries</caption>
          <thead className="text-xs text-muted">
            <tr>
              <Th>Month</Th>
              <Th>Channel</Th>
              {FIGURES.map(([key, label]) => (
                <Th key={key} className="text-right">
                  {label}
                </Th>
              ))}
              <Th className="text-right">
                <abbr title="Engagement rate" className="no-underline">
                  Eng. rate
                </abbr>
              </Th>
              <Th className="text-right">
                <abbr title="Click-through rate" className="no-underline">
                  CTR
                </abbr>
              </Th>
              {canRecord && (
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="text-ink">
                <Td className="whitespace-nowrap">{formatMonth(r.month)}</Td>
                <Td>{r.channel}</Td>
                {FIGURES.map(([key]) => (
                  <Num key={key}>{formatCount(r[key])}</Num>
                ))}
                <Num>{formatRate(r.engagement_rate)}</Num>
                <Num>{formatRate(r.click_through_rate)}</Num>
                {canRecord && (
                  <Td className="whitespace-nowrap text-right">
                    <ResultsDialog campaign={campaign} row={r} onDone={onDone} />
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

// ---------------------------------------------------------------------------------------
// Add results, or edit one entry (its channel and month stay; emptying every figure
// removes it).
// ---------------------------------------------------------------------------------------
function monthsAllowed(campaign: CampaignDetail): { min?: string; max: string } {
  const thisMonth = todayInManila().slice(0, 7);
  const end = campaign.end_date?.slice(0, 7);
  return {
    min: campaign.start_date?.slice(0, 7),
    max: end && end < thisMonth ? end : thisMonth,
  };
}

function ResultsDialog({
  campaign,
  row,
  onDone,
}: {
  campaign: CampaignDetail;
  row?: CampaignResultRow;
  onDone: (message: string) => void;
}) {
  const { min, max } = monthsAllowed(campaign);
  const editing = row !== undefined;
  return (
    <FormDialogButton
      label={editing ? "Edit" : "Add results"}
      icon={editing ? Pencil : Plus}
      primary={!editing}
      wide
      buttonClassName={editing ? small : undefined}
      ariaLabel={editing ? `Edit ${row.channel}, ${formatMonth(row.month)}` : undefined}
      title={
        editing ? `${row.channel}, ${formatMonth(row.month)}` : `Add results to ${campaign.code}`
      }
      submitLabel="Save results"
      pendingLabel="Saving…"
      action={(prev, formData) =>
        saveResults(
          campaign.id,
          editing && FIGURES.every(([key]) => !String(formData.get(key) ?? "").trim()),
          prev,
          formData,
        )
      }
      onDone={onDone}
    >
      {(state) => (
        <>
          {editing ? (
            <>
              <input type="hidden" name="channel_id" value={row.channel_id} />
              <input type="hidden" name="month" value={row.month} />
              <p className="text-[13px] text-muted">
                To remove this entry, empty every figure and save.
              </p>
            </>
          ) : (
            <>
              <RequiredLegend />
              <div className="grid gap-4 sm:grid-cols-2">
                <ChannelSelect campaign={campaign} error={state.fieldErrors?.channel_id} />
                <InputField
                  name="month"
                  label="Month"
                  type="month"
                  required
                  min={min}
                  max={max}
                  defaultValue={max}
                  error={state.fieldErrors?.month}
                />
              </div>
              <p className="text-[13px] text-muted">
                Saving a channel and month that already has figures replaces them. Leave out any
                figure the platform doesn&apos;t give.
              </p>
            </>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {FIGURES.map(([key, label, hint]) => (
              <InputField
                key={key}
                name={key}
                label={label}
                inputMode="numeric"
                hint={hint}
                defaultValue={row && row[key] !== null ? String(row[key]) : undefined}
                error={state.fieldErrors?.[key]}
              />
            ))}
          </div>
        </>
      )}
    </FormDialogButton>
  );
}

function ChannelSelect({ campaign, error }: { campaign: CampaignDetail; error?: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        Channel
        <RequiredMark />
      </label>
      <Select
        id={id}
        name="channel_id"
        defaultValue={campaign.channels.length === 1 ? campaign.channels[0].id : ""}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="" disabled>
          Choose a channel
        </option>
        {campaign.channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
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

function Num({ children }: { children: ReactNode }) {
  return <Td className="whitespace-nowrap text-right tabular-nums">{children}</Td>;
}
