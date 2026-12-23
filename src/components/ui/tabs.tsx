// Tabs: one look everywhere. The words sit on a thin line and the chosen tab is underlined in
// green, so tabs never compete with the green buttons. Use TabLinks when each tab has its
// own address (Settings & Lists, Roles, Campaigns); the campaign page's client tabs use the
// same classes. A small filter switch, like the user page's activity filter, is not a tab.
import Link from "next/link";

// No overflow scrolling: the active tab's underline sits 1px over the line (-mb-px), which
// would make a scrolling row scroll up and down too. Pages have two or three tabs.
export const TAB_LIST = "flex flex-wrap gap-x-6 border-b border-line";

export function tabClass(active: boolean): string {
  return `-mb-px inline-flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 text-sm font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
    active
      ? "border-brand text-ink"
      : "border-transparent text-muted hover:border-line-strong hover:text-ink"
  }`;
}

export function TabLinks({
  label,
  tabs,
}: {
  /** Names the navigation for screen readers. */
  label: string;
  tabs: { label: string; href: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label}>
      <ul className={TAB_LIST}>
        {tabs.map((t) => (
          <li key={t.href} className="flex">
            <Link
              href={t.href}
              scroll={false}
              aria-current={t.active ? "page" : undefined}
              className={tabClass(t.active)}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
