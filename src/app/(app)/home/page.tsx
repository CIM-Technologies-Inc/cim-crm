import type { Metadata } from "next";
import { ChartColumn, ChartPie, Gauge } from "lucide-react";

import { PageBody, PageHeader } from "@/components/shell/page-header";
import { APP_NAME } from "@/config/app";

export const metadata: Metadata = { title: "Home" };

// Home: the welcome and a clear "not built yet" message where the dashboard will go
// (product owner, 2026-12-23). No grey bars, which looked like the page was still loading,
// no shortcut cards, which repeated the sidebar, and no numbers or sample data until
// Reports & Analytics.
export default function HomePage() {
  return (
    <>
      <PageHeader title={`Welcome to ${APP_NAME}`} />
      <PageBody>
        <section
          aria-labelledby="dashboard-heading"
          className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-line-strong px-6 py-14 text-center"
        >
          <div aria-hidden="true" className="flex items-end gap-3 text-brand">
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft">
              <Gauge className="size-6" />
            </span>
            <span className="inline-flex size-14 items-center justify-center rounded-xl bg-brand-soft">
              <ChartColumn className="size-7" />
            </span>
            <span className="inline-flex size-12 items-center justify-center rounded-xl bg-brand-soft">
              <ChartPie className="size-6" />
            </span>
          </div>
          <div className="space-y-1">
            <h2 id="dashboard-heading" className="font-heading text-lg font-semibold text-ink">
              Your dashboard is coming soon
            </h2>
            <p className="max-w-md text-sm text-muted">
              Key figures and charts will appear here once they are built. Use the menu on the left
              to get started.
            </p>
          </div>
        </section>
      </PageBody>
    </>
  );
}
