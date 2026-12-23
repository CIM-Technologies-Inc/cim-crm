"use client";

// Application shell (kickoff §8.5; v2 UI direction, 2026-12-16).
// Desktop: a soft green sidebar that can collapse to icons. The logo and the user's card stay
// in place; only the module list scrolls. With no saved choice it is open on wide screens and
// icons-only on tablets (1024-1279px). Phones: a slim top bar and a slide-in menu.
// Rail styles are plain Tailwind classes on data-rail (auto | yes | no), so the first paint is
// already right and nothing jumps after loading.
// Modules that work are listed in their groups; the "coming soon" ones are folded into one
// closed group at the bottom (still visible to everyone, kickoff §8.2 and OD-5). It opens
// with a click, and is open whenever one of its pages is the current page.
import Image from "next/image";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Hourglass, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";

import { APP_NAME, SIDEBAR_COOKIE, type SidebarRail } from "@/config/app";
import { MODULE_GROUPS, visibleModules, type ModuleEntry } from "@/config/modules";

import { ModuleIcon } from "./module-icon";
import { FULL_ONLY, RAIL_ITEM, RAIL_ONLY_BLOCK, RAIL_ONLY_FLEX } from "./rail-classes";

interface AppShellProps {
  children: ReactNode;
  /** The signed-in user's permission keys. */
  permissions: readonly string[];
  /** Bottom of the sidebar: the current user's card with Sign out. */
  userArea?: ReactNode;
  /** The saved sidebar choice for this browser (SIDEBAR_COOKIE). */
  initialRail?: SidebarRail;
}

export function AppShell({ children, permissions, userArea, initialRail = "auto" }: AppShellProps) {
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [rail, setRail] = useState<SidebarRail>(initialRail);
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);

  // A new page closes the phone menu and any tooltip, also when the page was changed by
  // something other than a menu click (for example "Leave without saving").
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setNavOpen(false);
    setTip(null);
  }
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const modules = visibleModules(permissions);

  const isRailNow = () => (navRef.current?.getBoundingClientRect().width ?? 999) < 100;

  function toggleRail() {
    const next: SidebarRail = isRailNow() ? "no" : "yes";
    setRail(next);
    setTip(null);
    document.cookie = `${SIDEBAR_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  // Name tooltips for the icons-only sidebar. Fixed position, so the scrolling list
  // does not clip them.
  function showTip(label: string, el: HTMLElement) {
    if (!isRailNow()) return;
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 8 });
  }
  const hideTip = () => setTip(null);

  // Keep the current page's item in view inside the scrolling list. Only the list scrolls.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !item) return;
    const margin = 16;
    const box = list.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.top < box.top + margin) list.scrollTop -= box.top + margin - rect.top;
    else if (rect.bottom > box.bottom - margin) {
      list.scrollTop += rect.bottom - (box.bottom - margin);
    }
  }, [pathname, navOpen, rail]);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:text-ink"
      >
        Skip to main content
      </a>

      {/* Phones: slim top bar with the menu button. */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-sidebar-line bg-sidebar px-1.5 lg:hidden">
        <button
          type="button"
          className="flex size-11 items-center justify-center rounded-lg text-ink hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          aria-expanded={navOpen}
          aria-controls="main-navigation"
          onClick={() => setNavOpen(true)}
        >
          <Menu className="size-[22px]" aria-hidden="true" />
          <span className="sr-only">Open navigation</span>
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
        ref={navRef}
        id="main-navigation"
        aria-label="Main"
        data-rail={rail}
        onKeyDown={(e) => {
          if (e.key === "Escape") setNavOpen(false);
        }}
        className={`group/nav ${navOpen ? "flex" : "hidden"} fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] flex-col border-r border-sidebar-line bg-sidebar lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:max-w-none lg:shrink-0 lg:data-[rail=yes]:w-16 lg:max-xl:data-[rail=auto]:w-16`}
      >
        {/* Fixed top: logo, and the collapse (desktop) or close (phone) button. */}
        <div className="flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-line px-3">
          <div className={`min-w-0 flex-1 pl-1 ${FULL_ONLY}`}>
            <Brand />
          </div>
          <div className={`flex-1 justify-center ${RAIL_ONLY_FLEX}`}>
            <Brand iconOnly />
          </div>
          <button
            type="button"
            onClick={toggleRail}
            className={`hidden size-8 items-center justify-center rounded-md text-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-brand lg:flex ${FULL_ONLY}`}
            title="Collapse sidebar"
          >
            <PanelLeftClose className="size-[18px]" aria-hidden="true" />
            <span className="sr-only">Collapse sidebar</span>
          </button>
          <button
            type="button"
            onClick={() => setNavOpen(false)}
            className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-brand lg:hidden"
          >
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">Close navigation</span>
          </button>
        </div>

        {/* The only part that scrolls. The edges fade so it is clear there is more. */}
        <div
          ref={listRef}
          onScroll={hideTip}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 [mask-image:linear-gradient(to_bottom,transparent,black_12px,black_calc(100%-16px),transparent)]"
        >
          <NavList
            modules={modules}
            pathname={pathname}
            onNavigate={() => {
              setNavOpen(false);
              hideTip();
            }}
            onTip={showTip}
            onTipEnd={hideTip}
          />
        </div>

        {/* Fixed bottom: expand button (icons-only mode) and the user's card with Sign out. */}
        <div className="shrink-0 space-y-1 border-t border-sidebar-line px-3 py-3">
          <button
            type="button"
            onClick={toggleRail}
            onMouseEnter={(e) => showTip("Expand sidebar", e.currentTarget)}
            onMouseLeave={hideTip}
            className={`mx-auto size-9 items-center justify-center rounded-md text-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-brand ${RAIL_ONLY_FLEX}`}
          >
            <PanelLeftOpen className="size-[18px]" aria-hidden="true" />
            <span className="sr-only">Expand sidebar</span>
          </button>
          {userArea}
        </div>
      </nav>

      {tip && (
        <div
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-[13px] font-medium text-white shadow-sm"
        >
          {tip.label}
        </div>
      )}

      <main id="main" className="min-w-0 flex-1 bg-card">
        {children}
      </main>
    </div>
  );
}

function Brand({ iconOnly = false }: { iconOnly?: boolean }) {
  return (
    <NextLink
      href="/home"
      aria-label={iconOnly ? `${APP_NAME} home` : undefined}
      className="flex items-center gap-2.5 rounded-lg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <Image
        src="/brand/cim-mark.png"
        alt={iconOnly ? "" : "CIM Technologies"}
        width={iconOnly ? 34 : 36}
        height={iconOnly ? 19 : 21}
        priority
      />
      {!iconOnly && (
        <span className="font-heading text-[17px] font-semibold text-brand-dark">{APP_NAME}</span>
      )}
    </NextLink>
  );
}

function NavList({
  modules,
  pathname,
  onNavigate,
  onTip,
  onTipEnd,
}: {
  modules: readonly ModuleEntry[];
  pathname: string;
  onNavigate: () => void;
  onTip: (label: string, el: HTMLElement) => void;
  onTipEnd: () => void;
}) {
  const ready = modules.filter((m) => m.status !== "coming_soon");
  const soon = modules.filter((m) => m.status === "coming_soon");
  const ungrouped = ready.filter((m) => m.group === null);
  const groups = MODULE_GROUPS.map((group) => ({
    group,
    items: ready.filter((m) => m.group === group),
  })).filter((g) => g.items.length > 0);
  const item = (m: ModuleEntry) => (
    <NavItem
      key={m.key}
      module={m}
      pathname={pathname}
      onNavigate={onNavigate}
      onTip={onTip}
      onTipEnd={onTipEnd}
    />
  );

  return (
    <div>
      <ul className="space-y-px">{ungrouped.map(item)}</ul>
      {groups.map(({ group, items }) => (
        <section key={group} aria-labelledby={`nav-group-${group}`} className="mt-4">
          <h2
            id={`nav-group-${group}`}
            className={`px-2.5 pb-1 text-xs font-medium text-muted ${FULL_ONLY}`}
          >
            {group}
          </h2>
          <div aria-hidden="true" className={`mx-2 mb-2 h-px bg-sidebar-line ${RAIL_ONLY_BLOCK}`} />
          <ul className="space-y-px">{items.map(item)}</ul>
        </section>
      ))}
      {soon.length > 0 && (
        <ComingSoonGroup
          items={soon}
          pathname={pathname}
          onTip={onTip}
          onTipEnd={onTipEnd}
          renderItem={item}
        />
      )}
    </div>
  );
}

function isActive(m: ModuleEntry, pathname: string) {
  return pathname === m.path || pathname.startsWith(`${m.path}/`);
}

/** The modules not built yet, in one group that starts closed. */
function ComingSoonGroup({
  items,
  pathname,
  onTip,
  onTipEnd,
  renderItem,
}: {
  items: readonly ModuleEntry[];
  pathname: string;
  onTip: (label: string, el: HTMLElement) => void;
  onTipEnd: () => void;
  renderItem: (m: ModuleEntry) => ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const listId = useId();
  const open = opened || items.some((m) => isActive(m, pathname));
  const label = `Coming soon (${items.length})`;
  return (
    <section aria-label="Coming soon" className="mt-4 border-t border-sidebar-line pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpened(!open)}
        onMouseEnter={(e) => onTip(label, e.currentTarget)}
        onMouseLeave={onTipEnd}
        onFocus={(e) => keyboardFocus(e.currentTarget) && onTip(label, e.currentTarget)}
        onBlur={onTipEnd}
        className={`flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand lg:h-9 ${RAIL_ITEM}`}
      >
        <Hourglass aria-hidden="true" className="size-[18px] shrink-0" />
        <span className={`min-w-0 flex-1 truncate text-left ${FULL_ONLY}`}>{label}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""} ${FULL_ONLY}`}
        />
        <span className={`sr-only ${RAIL_ONLY_BLOCK}`}>{label}</span>
      </button>
      {open && (
        <ul id={listId} className="mt-px space-y-px">
          {items.map(renderItem)}
        </ul>
      )}
    </section>
  );
}

function NavItem({
  module: m,
  pathname,
  onNavigate,
  onTip,
  onTipEnd,
}: {
  module: ModuleEntry;
  pathname: string;
  onNavigate: () => void;
  onTip: (label: string, el: HTMLElement) => void;
  onTipEnd: () => void;
}) {
  const active = isActive(m, pathname);
  const soon = m.status === "coming_soon";
  return (
    <li>
      <NextLink
        href={m.path}
        onClick={onNavigate}
        onMouseEnter={(e) => onTip(m.label, e.currentTarget)}
        onMouseLeave={onTipEnd}
        onFocus={(e) => keyboardFocus(e.currentTarget) && onTip(m.label, e.currentTarget)}
        onBlur={onTipEnd}
        aria-current={active ? "page" : undefined}
        className={`relative flex h-11 items-center gap-2.5 rounded-md px-2.5 text-sm no-underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand lg:h-9 ${RAIL_ITEM} ${
          active
            ? "bg-sidebar-active pr-6 font-semibold text-brand-hover after:absolute after:right-2 after:top-1/2 after:h-4 after:w-[3px] after:-translate-y-1/2 after:rounded-full after:bg-brand after:content-['']"
            : "text-ink/85 hover:bg-sidebar-hover hover:text-ink"
        }`}
      >
        <ModuleIcon
          name={m.icon}
          className={`size-[18px] shrink-0 ${active ? "text-brand" : "text-muted"}`}
        />
        <span className={`min-w-0 flex-1 truncate ${FULL_ONLY}`}>{m.label}</span>
        {/* Icons-only mode hides the words above, so screen readers still get the name. */}
        <span className={`sr-only ${RAIL_ONLY_BLOCK}`}>
          {m.label}
          {soon ? ", coming soon" : ""}
        </span>
      </NextLink>
    </li>
  );
}

// Tooltips open on focus only for keyboard users. A link clicked with the mouse keeps focus,
// and the browser focuses it again when the window comes back (after a screenshot, say),
// which would open the tooltip over the page with no pointer on it.
function keyboardFocus(el: HTMLElement): boolean {
  return el.matches(":focus-visible");
}
