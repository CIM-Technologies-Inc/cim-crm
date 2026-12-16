// Body for a base-system page whose screens are still being built (the administration pages).
// The page renders its own header, so the title shows before any data loads.
import type { ModuleEntry } from "@/config/modules";

import { ModuleIcon } from "./module-icon";
import { Frame, Panel } from "./page-header";

export function InProgressPanel({ module: m }: { module: ModuleEntry }) {
  return (
    <Frame className="max-w-3xl">
      <Panel className="flex items-start gap-4 p-6">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line">
          <ModuleIcon name={m.icon} className="size-5 text-brand" />
        </span>
        <p className="pt-2.5 text-muted">This page is being built.</p>
      </Panel>
    </Frame>
  );
}
