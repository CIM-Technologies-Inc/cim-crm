// The Change History screen: reads the search options from the URL and calls
// list_audit_logs (migrations 17 and 25), which checks audit_logs.view itself.
//
// Speed safeguards (migration 25): with no dates in the URL the screen shows the last 30
// days ("dates=all" lifts that), and the search counts and pages through at most 1,000
// matches.
import "server-only";

import { DEFAULT_PAGE_SIZE, parsePageSize } from "@/lib/paging";
import { createClient } from "@/lib/supabase/server";

import { EVENT_KEYS } from "./events";

/** Matches past this are not counted or paged (list_audit_logs, migration 25). */
export const AUDIT_CAP = 1000;
/** The default date range, in days up to and including today. */
export const AUDIT_DEFAULT_DAYS = 30;

export interface AuditQuery {
  from: string; // YYYY-MM-DD or ""
  to: string;
  tz: string; // the reader's IANA time zone, sent by the search form
  event: string; // "" (all), a group key, or an event key
  about: string;
  actor: string;
  page: number;
  /** Rows per page (?size=). */
  size: number;
  /** "dates=all": no date range at all. */
  allDates: boolean;
  /** No dates in the URL, so from and to hold the default last 30 days. */
  defaultRange: boolean;
}

export interface AuditRow {
  id: string;
  occurred_at: string;
  action: string;
  summary: string;
  detail: string | null;
  actor_type: "user" | "system" | "anonymous";
  actor_id: string | null;
  actor_name: string | null;
  about_id: string | null;
  about_name: string | null;
  total_count: number;
}

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/;

function validDate(value: string): string {
  if (!DATE.test(value)) return "";
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : "";
}

/** Today's date (YYYY-MM-DD) in a time zone, or in UTC if the zone is unknown. */
function today(tz: string): string {
  const now = new Date();
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Reads the search options from the URL. Anything unexpected falls back to the default.
 * With no dates and no "dates=all", the range is the last 30 days in the reader's time
 * zone (UTC on a first visit, before the search form has sent it).
 */
export function parseAuditQuery(params: SearchParams): AuditQuery {
  const tzParam = one(params.tz);
  const tz = tzParam.length <= 64 && TIME_ZONE.test(tzParam) ? tzParam : "UTC";
  const event = one(params.event);
  const page = Number.parseInt(one(params.page), 10);
  const size = parsePageSize(params.size);
  const defaultTo = today(tz);
  const defaultFrom = daysBefore(defaultTo, AUDIT_DEFAULT_DAYS - 1);
  let from = validDate(one(params.from));
  let to = validDate(one(params.to));
  const allDates = !from && !to && one(params.dates) === "all";
  // The search form sends the dates it shows, so the same 30 days still counts as the default.
  const defaultRange = (!from && !to && !allDates) || (from === defaultFrom && to === defaultTo);
  if (defaultRange) {
    from = defaultFrom;
    to = defaultTo;
  }
  return {
    from,
    to,
    tz,
    event: EVENT_KEYS.includes(event) ? event : "",
    about: one(params.about).trim().slice(0, 100),
    actor: one(params.actor).trim().slice(0, 100),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, Math.ceil(AUDIT_CAP / size)) : 1,
    size,
    allDates,
    defaultRange,
  };
}

/** Whether the person has searched for something. The default 30 days doesn't count. */
export function hasFilters(query: AuditQuery): boolean {
  const dates = !query.defaultRange && Boolean(query.from || query.to || query.allDates);
  return Boolean(dates || query.event || query.about || query.actor);
}

/** The Change History address with some options changed. Empty options are left out. */
export function auditHref(query: AuditQuery, change: Partial<AuditQuery> = {}): string {
  const q = { ...query, ...change };
  const params = new URLSearchParams();
  if (!q.defaultRange) {
    if (q.from) params.set("from", q.from);
    if (q.to) params.set("to", q.to);
    if (!q.from && !q.to && q.allDates) params.set("dates", "all");
  }
  if (q.tz !== "UTC") params.set("tz", q.tz);
  if (q.event) params.set("event", q.event);
  if (q.about) params.set("about", q.about);
  if (q.actor) params.set("actor", q.actor);
  if (q.page > 1) params.set("page", String(q.page));
  if (q.size !== DEFAULT_PAGE_SIZE) params.set("size", String(q.size));
  const search = params.toString();
  return `/admin/change-history${search ? `?${search}` : ""}`;
}

/** The same search over all dates, or back on the default last 30 days, from page 1. */
export function auditDatesHref(query: AuditQuery, allDates: boolean): string {
  return auditHref(query, { from: "", to: "", allDates, defaultRange: !allDates, page: 1 });
}

export type AuditResult =
  | {
      ok: true;
      rows: AuditRow[];
      /** At most AUDIT_CAP; see capped. */
      total: number;
      /** More than AUDIT_CAP entries match. */
      capped: boolean;
    }
  | { ok: false; reason: "dates" | "error" };

export async function fetchAuditLogs(query: AuditQuery): Promise<AuditResult> {
  if (query.from && query.to && query.from > query.to) return { ok: false, reason: "dates" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_audit_logs", {
    p_from: query.from || null,
    p_to: query.to || null,
    p_tz: query.tz,
    p_event: query.event || null,
    p_about: query.about || null,
    p_actor: query.actor || null,
    p_limit: query.size,
    p_offset: (query.page - 1) * query.size,
  });
  if (error) {
    console.error("list_audit_logs failed:", error.code);
    return { ok: false, reason: "error" };
  }
  const rows = (data ?? []) as AuditRow[];
  const count = rows.length ? Number(rows[0].total_count) : 0;
  return { ok: true, rows, total: Math.min(count, AUDIT_CAP), capped: count > AUDIT_CAP };
}
