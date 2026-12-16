import type { Metadata } from "next";

import { ComingSoonBadge } from "@/components/shell/coming-soon-badge";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { APP_NAME } from "@/config/app";

export const metadata: Metadata = { title: "Home" };

// Home placeholder (kickoff §8.4): the dashboard layout as empty outlines. No numbers, charts
// or sample data: the dashboard arrives with Reports & Analytics.
const KPI_SLOTS = ["kpi-1", "kpi-2", "kpi-3", "kpi-4"];
const PANEL_SLOTS = ["panel-1", "panel-2"];

export default function HomePage() {
  return (
    <>
      <PageHeader
        title={`Welcome to ${APP_NAME}`}
        description="Your marketing dashboard will appear here."
        badge={<ComingSoonBadge />}
      />
      <PageBody>
        <section aria-label="Key figures (coming soon)">
          {/* One strip split by thin lines, instead of four separate cards. */}
          <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
            {KPI_SLOTS.map((slot) => (
              <li key={slot} className="space-y-3 bg-card p-4">
                <span className="block h-3 w-24 rounded bg-surface" aria-hidden="true" />
                <span className="block h-6 w-16 rounded bg-surface" aria-hidden="true" />
                <p className="text-[13px] text-muted">Key figure: coming soon</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Charts (coming soon)">
          <ul className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            {PANEL_SLOTS.map((slot) => (
              <li key={slot} className="space-y-3">
                <span className="block h-3 w-28 rounded bg-surface" aria-hidden="true" />
                <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-line-strong text-sm text-muted">
                  Chart: coming soon
                </div>
              </li>
            ))}
          </ul>
        </section>
      </PageBody>
    </>
  );
}
