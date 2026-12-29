import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  BadgeCheck,
  Coins,
  Factory,
  KeyRound,
  Layers,
  Link2,
  ListChecks,
  MapPin,
  Megaphone,
  MessageSquareText,
  SlidersHorizontal,
  Tag,
  Timer,
  type LucideIcon,
} from "lucide-react";

import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { ListItemsPanel } from "@/components/settings/list-controls";
import { SettingEditor, SettingHistoryPanel } from "@/components/settings/setting-controls";
import { ChangeHistoryLink } from "@/components/ui/change-history-link";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { TabLinks } from "@/components/ui/tabs";
import { ViewOnlyTag } from "@/components/ui/view-only-tag";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";
import {
  SETTING_HISTORY_LIMIT,
  fetchSettings,
  type SettingWithHistory,
} from "@/lib/settings/settings";
import { fetchLists } from "@/lib/settings/lists";

export const metadata: Metadata = { title: "Settings & Lists" };

const PAGE = MODULES.find((m) => m.key === "admin_settings")!;

const TABS = [
  { key: "settings", label: "Settings" },
  { key: "lists", label: "Lists" },
] as const;
type Tab = (typeof TABS)[number]["key"];

// Per setting: an icon, and what changing it affects (shown next to Edit and Restore).
const SETTING_UI: Record<string, { icon: LucideIcon; effect: string }> = {
  "session.idle_timeout_hours": {
    icon: Timer,
    effect: "Applies to everyone from their next page load.",
  },
  "auth.temporary_password_lifetime_hours": {
    icon: KeyRound,
    effect: "Also applies to temporary passwords already given out.",
  },
  "campaigns.approval_threshold": {
    icon: BadgeCheck,
    effect: "Applies to campaigns submitted from now on.",
  },
};

// Settings & Lists (migration 19). The title shows at once; the tab, the permission check
// and the reads run on the server inside <Suspense>. list_settings and list_setting_history
// check settings.view again in the database; changes need settings.update. The lists are read
// with settings.view too; list changes need lists.update. The Marketing Director
// (lists.update_marketing, migration 32) sees the Lists tab alone, with the marketing lists, and
// can change those.
export default function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  return (
    <>
      <PageHeader title={PAGE.label} />
      <PageBody>
        <Suspense fallback={<ContentLoading label="Loading settings…" rows={6} />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
  );
}

async function Content({
  searchParams,
}: {
  searchParams: PageProps<"/admin/settings">["searchParams"];
}) {
  const [canView, canMarketing] = await Promise.all([
    can("settings.view"),
    can("lists.update_marketing"),
  ]);
  if (!canView && !canMarketing) return <NoAccess />;
  const params = await searchParams;
  const tab: Tab = params.tab === "lists" || !canView ? "lists" : "settings";
  const listParam = typeof params.list === "string" ? params.list : undefined;

  return (
    <div className="max-w-4xl space-y-6">
      {canView && <Tabs current={tab} />}
      <div id="settings-tabpanel">
        {tab === "settings" ? (
          <SettingsTab />
        ) : (
          <ListsTab listParam={listParam} canMarketing={canMarketing} />
        )}
      </div>
    </div>
  );
}

function Tabs({ current }: { current: Tab }) {
  return (
    <TabLinks
      label="Settings & Lists sections"
      tabs={TABS.map((t) => ({
        label: t.label,
        href: t.key === "settings" ? "/admin/settings" : `/admin/settings?tab=${t.key}`,
        active: t.key === current,
      }))}
    />
  );
}

async function SettingsTab() {
  const [settings, canUpdate, canViewHistory] = await Promise.all([
    fetchSettings(),
    can("settings.update"),
    can("audit_logs.view"),
  ]);

  if (!settings) {
    return (
      <div role="alert" className="space-y-1 rounded-xl border border-line bg-card px-5 py-6">
        <p className="font-medium text-danger-ink">Settings could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  return (
    <section aria-labelledby="settings-heading" className="space-y-3">
      <h2 id="settings-heading" className="sr-only">
        Settings
      </h2>
      {!canUpdate && <ViewOnlyTag meaning="Your role can view settings but not change them." />}
      <ul className="grid gap-4 md:grid-cols-2">
        {settings.map((s) => (
          <SettingCard
            key={s.id}
            setting={s}
            canUpdate={canUpdate}
            canViewHistory={canViewHistory}
          />
        ))}
      </ul>
    </section>
  );
}

function SettingCard({
  setting: s,
  canUpdate,
  canViewHistory,
}: {
  setting: SettingWithHistory;
  canUpdate: boolean;
  canViewHistory: boolean;
}) {
  const ui = SETTING_UI[s.key] ?? { icon: SlidersHorizontal, effect: "" };
  const Icon = ui.icon;
  const changed = s.historyTotal > 1;
  const unitLabel = s.unit && s.value === 1 && s.unit.endsWith("s") ? s.unit.slice(0, -1) : s.unit;

  const allHref = `/admin/change-history?${new URLSearchParams({ event: "settings", about: s.name })}`;
  const history = (
    <SettingHistoryPanel
      name={s.name}
      unit={s.unit}
      currentValue={s.value}
      total={s.historyTotal}
      canRestore={canUpdate}
      effect={ui.effect}
      entries={s.history.map((v) => ({
        id: v.id,
        value: v.value,
        kind: v.change_kind,
        changedAt: v.changed_at,
        changedBy: v.changed_by_name,
        isCurrent: v.is_current,
      }))}
      footer={
        s.historyTotal > s.history.length || canViewHistory ? (
          <p className="text-muted">
            {s.historyTotal > s.history.length && <>Showing the latest {SETTING_HISTORY_LIMIT}. </>}
            {canViewHistory && <ChangeHistoryLink href={allHref} />}
          </p>
        ) : undefined
      }
    />
  );

  return (
    <li className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="font-heading text-base font-semibold text-ink">{s.name}</h3>
          {changed && (
            <p className="text-[13px] text-muted">
              Changed <LocalDateTime value={s.updated_at} />
              {s.updated_by_name && <> by {s.updated_by_name}</>}
            </p>
          )}
        </div>
      </div>

      <p className="flex items-baseline gap-1.5">
        <span className="font-heading text-3xl font-semibold tabular-nums text-ink">{s.value}</span>
        {unitLabel && <span className="text-sm font-medium text-muted">{unitLabel}</span>}
      </p>

      {s.description && <p className="text-sm text-ink/80">{s.description}</p>}

      <div className="mt-auto border-t border-line-soft pt-4">
        {canUpdate ? (
          <SettingEditor
            settingId={s.id}
            name={s.name}
            value={s.value}
            unit={s.unit}
            min={s.min_value}
            max={s.max_value}
            effect={ui.effect}
            historyButton={history}
          />
        ) : (
          history
        )}
      </div>
    </li>
  );
}

// One icon per list; a list added later gets the generic one.
const LIST_ICONS: Record<string, LucideIcon> = {
  brands: Tag,
  channels: Megaphone,
  industries: Factory,
  reasons: MessageSquareText,
  campaign_types: Layers,
  currencies: Coins,
  regions: MapPin,
  link_mediums: Link2,
};

/** The lists the Marketing Director can change (lists.update_marketing, migration 32). */
const MARKETING_LISTS = new Set([
  "brands",
  "campaign_types",
  "channels",
  "industries",
  "link_mediums",
  "reasons",
  "regions",
]);

async function ListsTab({
  listParam,
  canMarketing,
}: {
  listParam: string | undefined;
  canMarketing: boolean;
}) {
  const [lists, canUpdate, canViewHistory] = await Promise.all([
    fetchLists(),
    can("lists.update"),
    can("audit_logs.view"),
  ]);

  if (!lists || lists.length === 0) {
    return (
      <div role="alert" className="space-y-1 rounded-xl border border-line bg-card px-5 py-6">
        <p className="font-medium text-danger-ink">The lists could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  const current = lists.find((l) => l.key === listParam) ?? lists[0];
  // Grouped by who keeps them (migration 33): the marketing lists, then Currencies and Expense
  // categories, A to Z inside each group. The Director sees only the first group.
  const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
  const groups = [
    { id: "marketing", label: "Marketing", lists: lists.filter((l) => MARKETING_LISTS.has(l.key)) },
    {
      id: "finance",
      label: "Finance and system",
      lists: lists.filter((l) => !MARKETING_LISTS.has(l.key)),
    },
  ]
    .map((g) => ({ ...g, lists: [...g.lists].sort(byName) }))
    .filter((g) => g.lists.length > 0);

  return (
    <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)] md:items-start">
      <nav
        aria-label="Lists"
        className="flex gap-2 overflow-x-auto pb-1 md:block md:space-y-3 md:overflow-visible md:rounded-xl md:border md:border-line md:bg-card md:p-2 md:shadow-sm"
      >
        {groups.map((g) => (
          <div key={g.id} className="flex shrink-0 gap-2 md:block">
            <p
              id={`lists-group-${g.id}`}
              className="hidden px-3 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase md:block"
            >
              {g.label}
            </p>
            <ul aria-labelledby={`lists-group-${g.id}`} className="flex gap-2 md:flex-col md:gap-1">
              {g.lists.map((l) => {
                const Icon = LIST_ICONS[l.key] ?? ListChecks;
                const selected = l.key === current.key;
                return (
                  <li key={l.key} className="shrink-0">
                    <Link
                      href={`/admin/settings?${new URLSearchParams({ tab: "lists", list: l.key })}`}
                      scroll={false}
                      aria-current={selected ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:border-transparent ${
                        selected
                          ? "border-brand bg-brand-soft font-semibold text-brand-hover"
                          : "border-line bg-card text-ink hover:bg-surface md:bg-transparent"
                      }`}
                    >
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      <span className="whitespace-nowrap md:flex-1">{l.name}</span>
                      <span
                        className={`text-[12px] tabular-nums ${selected ? "text-brand-hover" : "text-muted"}`}
                      >
                        <span className="sr-only">, </span>
                        {l.activeCount}
                        <span className="sr-only"> active</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <ListItemsPanel
        key={current.key}
        list={current}
        canUpdate={canUpdate || (canMarketing && MARKETING_LISTS.has(current.key))}
        historyHref={canViewHistory ? "/admin/change-history?event=lists" : null}
      />
    </div>
  );
}
