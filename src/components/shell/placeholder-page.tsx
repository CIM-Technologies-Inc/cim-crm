// The "coming soon" page for a future module (kickoff §8.3): the module name, its one-sentence
// description and a "Coming soon" badge. Nothing else: no forms, tables, data or buttons.
import type { ModuleEntry } from "@/config/modules";

import { ComingSoonBadge } from "./coming-soon-badge";
import { ModuleIcon } from "./module-icon";
import { PageBody, PageHeader } from "./page-header";

export function PlaceholderPage({ module: m }: { module: ModuleEntry }) {
  return (
    <>
      <PageHeader title={m.label} badge={<ComingSoonBadge />} />
      <PageBody>
        <div className="flex max-w-3xl items-center gap-4 border-y border-line py-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface">
            <ModuleIcon name={m.icon} className="size-5 text-brand" />
          </span>
          <p className="text-muted">{m.description}</p>
        </div>
      </PageBody>
    </>
  );
}
