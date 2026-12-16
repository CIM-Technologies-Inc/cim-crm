// Body for a base-system page whose screens are still being built (the administration pages).
// The page renders its own header, so the title shows before any data loads.
import type { ModuleEntry } from "@/config/modules";

import { ModuleIcon } from "./module-icon";

export function InProgressPanel({ module: m }: { module: ModuleEntry }) {
  return (
    <div className="flex max-w-3xl items-center gap-4 border-y border-line py-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface">
        <ModuleIcon name={m.icon} className="size-5 text-brand" />
      </span>
      <p className="text-muted">This page is being built.</p>
    </div>
  );
}
