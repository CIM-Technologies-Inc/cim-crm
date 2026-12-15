"use client";

// Application shell (kickoff §8.5): dark green header with the page title, navigation grouped
// as in the module registry, and the main content area. On small screens the navigation
// collapses behind a menu button.
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";

import { APP_NAME } from "@/config/app";
import {
  MODULE_GROUPS,
  findModuleByPath,
  visibleModules,
  type ModuleEntry,
} from "@/config/modules";

import { ComingSoonBadge } from "./coming-soon-badge";
import { ModuleIcon } from "./module-icon";

interface AppShellProps {
  children: ReactNode;
  /** The signed-in user's permission keys. Empty until sign-in is built (Slice C). */
  permissions: readonly string[];
  /** Right side of the header: the current-user menu (Slice C). */
  userArea?: ReactNode;
}

export function AppShell({ children, permissions, userArea }: AppShellProps) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const current = findModuleByPath(pathname);
  const modules = visibleModules(permissions);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2 focus:text-ink"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 bg-brand-primary text-white shadow">
        <div className="flex h-14 items-center gap-3 px-4">
          <button
            type="button"
            className="rounded p-2 hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden"
            aria-expanded={navOpen}
            aria-controls="main-navigation"
            onClick={() => setNavOpen((open) => !open)}
          >
            {navOpen ? (
              <X className="size-5" aria-hidden="true" />
            ) : (
              <Menu className="size-5" aria-hidden="true" />
            )}
            <span className="sr-only">{navOpen ? "Close navigation" : "Open navigation"}</span>
          </button>
          <NextLink
            href="/home"
            className="rounded font-semibold tracking-wide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {APP_NAME}
          </NextLink>
          <span className="text-white/60" aria-hidden="true">
            |
          </span>
          <p className="truncate text-lg font-medium">{current?.label ?? "Marketing Operations"}</p>
          <div className="ml-auto text-sm">{userArea}</div>
        </div>
      </header>

      <div className="flex flex-1">
        <nav
          id="main-navigation"
          aria-label="Main"
          className={`${navOpen ? "block" : "hidden"} fixed inset-x-0 bottom-0 top-14 z-30 overflow-y-auto border-r border-line bg-card p-3 lg:static lg:block lg:w-64 lg:shrink-0`}
        >
          <NavList modules={modules} pathname={pathname} onNavigate={() => setNavOpen(false)} />
        </nav>

        <main id="main" className="min-w-0 flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

function NavList({
  modules,
  pathname,
  onNavigate,
}: {
  modules: readonly ModuleEntry[];
  pathname: string;
  onNavigate: () => void;
}) {
  const ungrouped = modules.filter((m) => m.group === null);
  const groups = MODULE_GROUPS.map((group) => ({
    group,
    items: modules.filter((m) => m.group === group),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-4">
      <ul className="space-y-1">
        {ungrouped.map((m) => (
          <NavItem key={m.key} module={m} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </ul>
      {groups.map(({ group, items }) => (
        <section key={group} aria-labelledby={`nav-group-${group}`}>
          <h2
            id={`nav-group-${group}`}
            className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted"
          >
            {group}
          </h2>
          <ul className="space-y-1">
            {items.map((m) => (
              <NavItem key={m.key} module={m} pathname={pathname} onNavigate={onNavigate} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function NavItem({
  module: m,
  pathname,
  onNavigate,
}: {
  module: ModuleEntry;
  pathname: string;
  onNavigate: () => void;
}) {
  const active = pathname === m.path || pathname.startsWith(`${m.path}/`);
  return (
    <li>
      <NextLink
        href={m.path}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2 rounded px-2 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-accent ${
          active
            ? "bg-brand-accent-soft font-semibold text-brand-primary"
            : "text-ink hover:bg-surface"
        }`}
      >
        <ModuleIcon name={m.icon} className="size-4 shrink-0" />
        <span className="flex-1">{m.label}</span>
        {m.status === "coming_soon" && <ComingSoonBadge compact />}
      </NextLink>
    </li>
  );
}
