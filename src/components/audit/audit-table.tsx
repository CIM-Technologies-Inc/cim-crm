// Change History results. Wide screens: a table. Phones: one compact block per entry.
import Link from "next/link";

import { LocalDateTime } from "@/components/ui/local-date-time";
import type { AuditRow } from "@/lib/audit/list";

function doneBy(row: AuditRow): string {
  if (row.actor_type === "system") return "System";
  if (row.actor_type === "anonymous") return "Not signed in";
  return row.actor_name ?? "A removed user";
}

function About({ row }: { row: AuditRow }) {
  // A setting or list item: its name, no link (only users have a page).
  if (!row.about_id) {
    return row.about_name ? (
      <span className="text-ink">{row.about_name}</span>
    ) : (
      <span className="text-muted">—</span>
    );
  }
  return (
    <Link
      href={`/admin/users/${row.about_id}`}
      className="text-ink no-underline hover:text-brand hover:underline"
    >
      {row.about_name ?? "A removed user"}
    </Link>
  );
}

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  return (
    <>
      {/* Phones */}
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="space-y-0.5 px-1 py-3 text-sm">
            <p className="text-[13px] text-muted">
              <LocalDateTime value={r.occurred_at} />
            </p>
            <p className="text-ink">
              <span className="font-medium">{r.summary}</span>
              {r.detail && <span className="text-ink/80">: {r.detail}</span>}
            </p>
            <p className="text-[13px] text-muted">
              About <About row={r} /> · by {doneBy(r)}
            </p>
          </li>
        ))}
      </ul>

      {/* Tablets and wider */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[48rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Change history</caption>
          <thead className="text-xs text-muted">
            <tr>
              {["Date and time", "Event", "Details", "About", "Done by"].map((h) => (
                <th key={h} scope="col" className="border-b border-line px-3 py-2.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-surface/60">
                <td className="whitespace-nowrap border-b border-line-soft px-3 py-2.5 tabular-nums text-ink/80">
                  <LocalDateTime value={r.occurred_at} />
                </td>
                <td className="border-b border-line-soft px-3 py-2.5 font-medium text-ink">
                  {r.summary}
                </td>
                <td className="max-w-[18rem] break-words border-b border-line-soft px-3 py-2.5 text-ink/80">
                  {r.detail ?? <span className="text-muted">—</span>}
                </td>
                <td className="border-b border-line-soft px-3 py-2.5">
                  <About row={r} />
                </td>
                <td className="border-b border-line-soft px-3 py-2.5 text-ink/80">{doneBy(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
