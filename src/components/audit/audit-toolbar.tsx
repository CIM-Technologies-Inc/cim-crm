// Search form for the Change History screen. A plain GET form: every option lives in the
// URL, so a search can be bookmarked or shared, and Back and refresh keep it.
import Form from "next/form";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { Select, controlClass } from "@/components/ui/select";
import { EVENT_GROUPS } from "@/lib/audit/events";
import { auditHref, hasFilters, type AuditQuery } from "@/lib/audit/list";
import { DEFAULT_PAGE_SIZE } from "@/lib/paging";

import { TimeZoneField } from "./time-zone-field";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[13px] font-medium text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

export function AuditToolbar({ query }: { query: AuditQuery }) {
  return (
    <Form
      action="/admin/change-history"
      role="search"
      aria-label="Search the change history"
      className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[9.5rem_9.5rem_minmax(12rem,1fr)_minmax(10rem,1fr)_minmax(10rem,1fr)_auto] xl:items-end"
    >
      <Field id="ch-from" label="From">
        <input
          id="ch-from"
          name="from"
          type="date"
          defaultValue={query.from}
          max={query.to || undefined}
          className={controlClass}
        />
      </Field>
      <Field id="ch-to" label="To">
        <input
          id="ch-to"
          name="to"
          type="date"
          defaultValue={query.to}
          min={query.from || undefined}
          className={controlClass}
        />
      </Field>
      <div className="col-span-2 md:col-span-1">
        <Field id="ch-event" label="Event">
          <Select id="ch-event" name="event" defaultValue={query.event}>
            <option value="">All events</option>
            {EVENT_GROUPS.map((g) => (
              <optgroup key={g.key} label={g.groupLabel}>
                <option value={g.key}>{g.label}</option>
                {g.events.map((e) => (
                  <option key={e.key} value={e.key}>
                    {e.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
      </div>
      <Field id="ch-about" label="About">
        <input
          id="ch-about"
          name="about"
          type="search"
          defaultValue={query.about}
          maxLength={100}
          placeholder="User, setting or list item"
          className={controlClass}
        />
      </Field>
      <Field id="ch-actor" label="Done by">
        <input
          id="ch-actor"
          name="actor"
          type="search"
          defaultValue={query.actor}
          maxLength={100}
          placeholder="Name or email"
          className={controlClass}
        />
      </Field>
      <TimeZoneField fallback={query.tz} />
      {query.allDates && <input type="hidden" name="dates" value="all" />}
      {query.size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={query.size} />}
      <div className="col-span-2 flex items-center gap-2 md:col-span-1">
        <button type="submit" className={buttonClass.primary}>
          Search
        </button>
        {hasFilters(query) && (
          <Link
            href={auditHref(query, {
              from: "",
              to: "",
              allDates: false,
              defaultRange: true,
              event: "",
              about: "",
              actor: "",
              page: 1,
            })}
            className={buttonClass.ghost}
          >
            Clear filters
          </Link>
        )}
      </div>
    </Form>
  );
}
