import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KeyRound, SlidersHorizontal, Timer, type LucideIcon } from "lucide-react";

import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { SettingEditor, SettingHistoryPanel } from "@/components/settings/setting-controls";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";
import {
  SETTING_HISTORY_LIMIT,
  fetchSettings,
  type SettingWithHistory,
} from "@/lib/settings/settings";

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
};

// Settings & Lists (migration 19). The title shows at once; the tab, the permission check
// and the reads run on the server inside <Suspense>. list_settings and list_setting_history
// check settings.view again in the database; changes need settings.update.
export default function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  return (
    <>
      <PageHeader title={PAGE.label} description={PAGE.description} />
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
  if (!(await can("settings.view"))) return <NoAccess />;
  const tabParam = (await searchParams).tab;
  const tab: Tab = tabParam === "lists" ? "lists" : "settings";

  return (
    <div className="max-w-4xl space-y-6">
      <Tabs current={tab} />
      <div id="settings-tabpanel">
        {tab === "settings" ? (
          <SettingsTab />
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong bg-card px-5 py-8 text-center text-sm text-muted">
            The editable lists will appear here.
          </p>
        )}
      </div>
    </div>
  );
}

function Tabs({ current }: { current: Tab }) {
  return (
    <nav aria-label="Settings & Lists sections">
      <ul className="inline-flex gap-1 rounded-xl border border-line bg-card p-1 shadow-sm">
        {TABS.map((t) => {
          const active = t.key === current;
          return (
            <li key={t.key}>
              <Link
                href={t.key === "settings" ? "/admin/settings" : `/admin/settings?tab=${t.key}`}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-9 items-center rounded-lg px-4 text-sm font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  active ? "bg-brand text-white" : "text-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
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
      {!canUpdate && (
        <p className="text-sm text-muted">Your role can view settings but not change them.</p>
      )}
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
            {canViewHistory && (
              <Link href={allHref} className="text-brand underline-offset-2 hover:underline">
                See all changes in Change History
              </Link>
            )}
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
          <p className="text-[13px] text-muted">
            {changed ? (
              <>
                Changed <LocalDateTime value={s.updated_at} />
                {s.updated_by_name && <> by {s.updated_by_name}</>}
              </>
            ) : (
              "Not changed since setup"
            )}
          </p>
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
