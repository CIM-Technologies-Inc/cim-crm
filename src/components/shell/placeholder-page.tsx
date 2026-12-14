// The "coming soon" page for a future module (kickoff §8.3): the module name, its one-sentence
// description and a "Coming soon" badge. Nothing else: no forms, tables, data or buttons.
import type { ModuleEntry } from "@/config/modules";

import { ComingSoonBadge } from "./coming-soon-badge";
import { ModuleIcon } from "./module-icon";

export function PlaceholderPage({ module: m }: { module: ModuleEntry }) {
  return (
    <section className="mx-auto max-w-3xl rounded-lg border border-line bg-card p-8 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <ModuleIcon name={m.icon} className="size-6 text-brand-accent" />
        <h1 className="text-2xl font-semibold text-ink">{m.label}</h1>
        <ComingSoonBadge />
      </div>
      <p className="mt-3 text-muted">{m.description}</p>
    </section>
  );
}
