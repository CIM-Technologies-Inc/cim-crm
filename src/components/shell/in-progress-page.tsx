// Stub for a base-system page whose screens are built in Slice C (sign-in and administration).
import type { ModuleEntry } from "@/config/modules";

import { ModuleIcon } from "./module-icon";

export function InProgressPage({ module: m }: { module: ModuleEntry }) {
  return (
    <section className="mx-auto max-w-3xl rounded-lg border border-line bg-card p-8 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <ModuleIcon name={m.icon} className="size-6 text-brand-accent" />
        <h1 className="text-2xl font-semibold text-ink">{m.label}</h1>
      </div>
      <p className="mt-3 text-muted">{m.description}</p>
      <p className="mt-4 text-sm text-muted">
        This page is being built. It will open once sign-in is in place.
      </p>
    </section>
  );
}
