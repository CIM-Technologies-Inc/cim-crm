// The Change History screen: reads the search options from the URL and calls
// list_audit_logs (migration 17), which checks audit_logs.view itself.
import "server-only";

import { createClient } from "@/lib/supabase/server";

import { EVENT_KEYS } from "./events";

export const AUDIT_PAGE_SIZE = 25;
const MAX_PAGE = 10_000;

export interface AuditQuery {
  from: string; // YYYY-MM-DD or ""
  to: string;
  tz: string; // the reader's IANA time zone, sent by the search form
  event: string; // "" (all), a group key, or an event key
  about: string;
  actor: string;
  page: number;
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

/** Reads the search options from the URL. Anything unexpected falls back to the default. */
export function parseAuditQuery(params: SearchParams): AuditQuery {
  const tz = one(params.tz);
  const event = one(params.event);
  const page = Number.parseInt(one(params.page), 10);
  return {
    from: validDate(one(params.from)),
    to: validDate(one(params.to)),
    tz: tz.length <= 64 && TIME_ZONE.test(tz) ? tz : "UTC",
    event: EVENT_KEYS.includes(event) ? event : "",
    about: one(params.about).trim().slice(0, 100),
    actor: one(params.actor).trim().slice(0, 100),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
  };
}

export function hasFilters(query: AuditQuery): boolean {
  return Boolean(query.from || query.to || query.event || query.about || query.actor);
}

/** The Change History address with some options changed. Empty options are left out. */
export function auditHref(query: AuditQuery, change: Partial<AuditQuery> = {}): string {
  const q = { ...query, ...change };
  const params = new URLSearchParams();
  if (q.from) params.set("from", q.from);
  if (q.to) params.set("to", q.to);
  if ((q.from || q.to) && q.tz !== "UTC") params.set("tz", q.tz);
  if (q.event) params.set("event", q.event);
  if (q.about) params.set("about", q.about);
  if (q.actor) params.set("actor", q.actor);
  if (q.page > 1) params.set("page", String(q.page));
  const search = params.toString();
  return `/admin/change-history${search ? `?${search}` : ""}`;
}

export type AuditResult =
  { ok: true; rows: AuditRow[]; total: number } | { ok: false; reason: "dates" | "error" };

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
    p_limit: AUDIT_PAGE_SIZE,
    p_offset: (query.page - 1) * AUDIT_PAGE_SIZE,
  });
  if (error) {
    console.error("list_audit_logs failed:", error.code);
    return { ok: false, reason: "error" };
  }
  const rows = (data ?? []) as AuditRow[];
  return { ok: true, rows, total: rows.length ? Number(rows[0].total_count) : 0 };
}
