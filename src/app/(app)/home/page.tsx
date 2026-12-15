import type { Metadata } from "next";

import { ComingSoonBadge } from "@/components/shell/coming-soon-badge";
import { APP_NAME } from "@/config/app";

export const metadata: Metadata = { title: "Home" };

// Home placeholder (kickoff §8.4): the layout of docs/reference/prototype-dashboard.png as empty
// outlines. No numbers, charts or sample data: the dashboard arrives with Reports & Analytics.
const KPI_SLOTS = ["kpi-1", "kpi-2", "kpi-3", "kpi-4"];
const PANEL_SLOTS = ["panel-1", "panel-2", "panel-3", "panel-4"];

export default function HomePage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-ink">Welcome to {APP_NAME}</h1>
        <ComingSoonBadge />
      </div>
      <p className="text-muted">Your marketing dashboard will appear here.</p>

      <section aria-label="Filters (coming soon)">
        <div className="flex h-14 items-center rounded-lg border border-dashed border-line bg-card px-4 text-sm text-muted">
          Filters will appear here.
        </div>
      </section>

      <section aria-label="Key figures (coming soon)">
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {KPI_SLOTS.map((slot) => (
            <li
              key={slot}
              className="flex h-28 flex-col justify-between rounded-lg border border-dashed border-line bg-card p-4"
            >
              <span className="h-3 w-24 rounded bg-surface" aria-hidden="true" />
              <span className="text-sm text-muted">Key figure: coming soon</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Charts (coming soon)">
        <ul className="grid gap-4 lg:grid-cols-2">
          {PANEL_SLOTS.map((slot) => (
            <li
              key={slot}
              className="flex h-64 items-center justify-center rounded-lg border border-dashed border-line bg-card p-4 text-sm text-muted"
            >
              Chart: coming soon
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
