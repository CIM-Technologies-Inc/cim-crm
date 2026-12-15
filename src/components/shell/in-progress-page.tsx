// Stub for a base-system page whose screens are still being built (the administration pages).
import type { ModuleEntry } from "@/config/modules";

import { ModuleIcon } from "./module-icon";
import { Frame, PageBody, PageHeader, Panel } from "./page-header";

export function InProgressPage({ module: m }: { module: ModuleEntry }) {
  return (
    <>
      <PageHeader title={m.label} description={m.description} />
      <PageBody>
        <Frame className="max-w-3xl">
          <Panel className="flex items-start gap-4 p-6">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line">
              <ModuleIcon name={m.icon} className="size-5 text-brand" />
            </span>
            <p className="pt-2.5 text-muted">This page is being built.</p>
          </Panel>
        </Frame>
      </PageBody>
    </>
  );
}
