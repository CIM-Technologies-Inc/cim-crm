"use client";

// Application shell (kickoff §8.5; CIM CRM UI direction): a soft green sidebar with the logo,
// navigation grouped as in the module registry and the signed-in user's card at the bottom.
// Each page renders its own header (PageHeader). On small screens the sidebar slides in from
// a menu button in a slim top bar.
import Image from "next/image";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";

import { APP_NAME } from "@/config/app";
import { MODULE_GROUPS, visibleModules, type ModuleEntry } from "@/config/modules";

import { ComingSoonBadge } from "./coming-soon-badge";
import { ModuleIcon } from "./module-icon";

interface AppShellProps {
  children: ReactNode;
  /** The signed-in user's permission keys. */
  permissions: readonly string[];
  /** Bottom of the sidebar: the current user's card with Sign out. */
  userArea?: ReactNode;
}

export function AppShell({ children, permissions, userArea }: AppShellProps) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const modules = visibleModules(permissions);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:text-ink"
      >
        Skip to main content
      </a>

      {/* Small screens: slim top bar with the menu button. */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-sidebar-line bg-sidebar px-3 lg:hidden">
        <button
          type="button"
          className="rounded-lg p-2 text-ink hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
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
        <Brand />
      </div>

      {navOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-ink/30 lg:hidden"
          onClick={() => setNavOpen(false)}
        />
      )}

      <nav
        id="main-navigation"
        aria-label="Main"
        className={`${navOpen ? "flex" : "hidden"} fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto border-r border-sidebar-line bg-sidebar px-3.5 py-5 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:max-w-none lg:shrink-0`}
      >
        <div className="px-1">
          <Brand />
        </div>
        <div className="border-t border-dashed border-sidebar-line" />
        <NavList modules={modules} pathname={pathname} onNavigate={() => setNavOpen(false)} />
        {userArea && <div className="mt-auto pt-2">{userArea}</div>}
      </nav>

      <main id="main" className="min-w-0 flex-1 bg-card">
        {children}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <NextLink
      href="/home"
      className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <Image src="/brand/cim-mark.png" alt="CIM Technologies" width={40} height={23} priority />
      <span className="font-heading text-lg font-semibold text-brand-dark">{APP_NAME}</span>
    </NextLink>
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
    <div className="space-y-5">
      <ul className="space-y-0.5">
        {ungrouped.map((m) => (
          <NavItem key={m.key} module={m} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </ul>
      {groups.map(({ group, items }) => (
        <section key={group} aria-labelledby={`nav-group-${group}`}>
          <h2 id={`nav-group-${group}`} className="px-3 pb-1.5 text-xs font-medium text-muted">
            {group}
          </h2>
          <ul className="space-y-0.5">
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
        className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
          active
            ? "bg-sidebar-active pr-6 font-semibold text-brand-hover after:absolute after:right-2 after:top-1/2 after:h-[18px] after:w-1 after:-translate-y-1/2 after:rounded-full after:bg-brand after:content-['']"
            : "text-ink/85 hover:bg-sidebar-hover hover:text-ink"
        }`}
      >
        <ModuleIcon
          name={m.icon}
          className={`size-[18px] shrink-0 ${active ? "text-brand" : "text-muted"}`}
        />
        <span className="flex-1">{m.label}</span>
        {m.status === "coming_soon" && <ComingSoonBadge compact />}
      </NextLink>
    </li>
  );
}
