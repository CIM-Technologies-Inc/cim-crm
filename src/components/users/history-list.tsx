"use client";

// A user's change history, grouped under day headings (Today, Yesterday, or the date) in
// the reader's own time zone. The server does not know that time zone, so until the
// browser takes over the entries are grouped by their UTC date.
import { useSyncExternalStore } from "react";

export interface HistoryItem {
  id: string;
  occurred_at: string;
  summary: string;
  detail: string | null;
  by: string;
}

const subscribe = () => () => {};

function dayKey(date: Date, inBrowser: boolean): string {
  if (!inBrowser) return date.toISOString().slice(0, 10);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayLabel(date: Date, inBrowser: boolean): string {
  if (!inBrowser) return date.toISOString().slice(0, 10);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(date, true) === dayKey(today, true)) return "Today";
  if (dayKey(date, true) === dayKey(yesterday, true)) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export function HistoryList({ items }: { items: HistoryItem[] }) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

  const days: { key: string; label: string; items: HistoryItem[] }[] = [];
  for (const item of items) {
    const date = new Date(item.occurred_at);
    const key = dayKey(date, inBrowser);
    const last = days[days.length - 1];
    if (last?.key === key) last.items.push(item);
    else days.push({ key, label: dayLabel(date, inBrowser), items: [item] });
  }

  return (
    <div className="border-t border-line">
      {days.map((day) => (
        <section key={day.key} aria-label={day.label}>
          <h3 className="border-b border-line-soft pb-1.5 pt-4 text-xs font-semibold uppercase tracking-wide text-muted">
            {day.label}
          </h3>
          <ol className="divide-y divide-line-soft">
            {day.items.map((item) => (
              <li
                key={item.id}
                className="grid grid-cols-[4.5rem_1fr] gap-x-3 py-2 text-sm sm:grid-cols-[4.5rem_1fr_auto] sm:items-baseline"
              >
                <time dateTime={item.occurred_at} className="tabular-nums text-muted">
                  {inBrowser
                    ? timeFormat.format(new Date(item.occurred_at))
                    : item.occurred_at.slice(11, 16)}
                </time>
                <p className="min-w-0 text-ink">
                  <span className="font-medium">{item.summary}</span>
                  {item.detail && <span className="text-ink/80">: {item.detail}</span>}
                </p>
                <p className="col-start-2 truncate text-[13px] text-muted sm:col-start-3 sm:max-w-[14rem] sm:text-right">
                  {item.by}
                </p>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
