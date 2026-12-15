// The "coming soon" page for a future module (kickoff §8.3): the module name, its one-sentence
// description and a "Coming soon" badge. Nothing else: no forms, tables, data or buttons.
import type { ModuleEntry } from "@/config/modules";

import { ComingSoonBadge } from "./coming-soon-badge";
import { ModuleIcon } from "./module-icon";
import { Frame, PageBody, PageHeader, Panel } from "./page-header";

export function PlaceholderPage({ module: m }: { module: ModuleEntry }) {
  return (
    <>
      <PageHeader title={m.label} badge={<ComingSoonBadge />} />
      <PageBody>
        <Frame className="max-w-3xl">
          <Panel className="flex items-start gap-4 p-6">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line">
              <ModuleIcon name={m.icon} className="size-5 text-brand" />
            </span>
            <p className="pt-2.5 text-muted">{m.description}</p>
          </Panel>
        </Frame>
      </PageBody>
    </>
  );
}
