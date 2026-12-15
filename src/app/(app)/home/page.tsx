import type { Metadata } from "next";

import { ComingSoonBadge } from "@/components/shell/coming-soon-badge";
import { Frame, PageBody, PageHeader, Panel } from "@/components/shell/page-header";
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
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {KPI_SLOTS.map((slot) => (
              <li key={slot}>
                <Frame>
                  <Panel className="flex items-start justify-between gap-3">
                    <div className="space-y-3">
                      <span className="block h-3 w-24 rounded bg-surface" aria-hidden="true" />
                      <span className="block h-6 w-16 rounded bg-surface" aria-hidden="true" />
                    </div>
                    <span
                      className="size-10 rounded-[10px] border border-dashed border-line"
                      aria-hidden="true"
                    />
                  </Panel>
                  <p className="px-3 pb-1.5 pt-2 text-sm text-muted">Key figure: coming soon</p>
                </Frame>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Charts (coming soon)">
          <ul className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            {PANEL_SLOTS.map((slot) => (
              <li key={slot}>
                <Frame className="h-full">
                  <Panel className="space-y-3">
                    <span className="block h-3 w-28 rounded bg-surface" aria-hidden="true" />
                    <span className="block h-6 w-20 rounded bg-surface" aria-hidden="true" />
                  </Panel>
                  <Panel className="flex h-64 items-center justify-center border-dashed text-sm text-muted">
                    Chart: coming soon
                  </Panel>
                </Frame>
              </li>
            ))}
          </ul>
        </section>
      </PageBody>
    </>
  );
}
