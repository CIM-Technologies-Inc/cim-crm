// The top of every signed-in page: its title, an optional one-line description, an optional
// badge next to the title, and the page's main actions on the right (for example "New user").
import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  badge,
  actions,
}: {
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-4 border-b border-line px-4 py-4 lg:px-7">
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-[22px] font-semibold text-ink">{title}</h1>
          {badge}
        </div>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The padded area under the page header. */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="space-y-5 px-4 py-6 lg:px-7">{children}</div>;
}

/**
 * The "card in a card" frame from the design: a tinted outer frame with white panels inside.
 * Pass one or more <Panel>s as children.
 */
export function Frame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1 rounded-2xl border border-line bg-panel p-1 ${className}`}>
      {children}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[10px] border border-line bg-card p-4 ${className}`}>{children}</div>
  );
}
