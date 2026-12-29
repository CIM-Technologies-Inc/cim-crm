"use client";

// The tabs on the campaign page: the campaign itself, its spend (for people who can see the
// budget, migration 28), its results, its tracking links (migration 34) and its status
// timeline. Keeps the page short: each is one click away instead of under a long page.
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { TAB_LIST, tabClass } from "@/components/ui/tabs";
import { SHOW_DETAILS_EVENT } from "@/lib/campaigns/format";

export interface CampaignTab {
  key: string;
  label: string;
  content: ReactNode;
}

/** The first tab is the campaign's details. */
export function CampaignTabs({ tabs }: { tabs: CampaignTab[] }) {
  const [tab, setTab] = useState(tabs[0].key);
  const id = useId();
  // "Go to this field" links (the submit check, the error summary) switch back to Details.
  const first = tabs[0].key;
  useEffect(() => {
    const show = () => setTab(first);
    window.addEventListener(SHOW_DETAILS_EVENT, show);
    return () => window.removeEventListener(SHOW_DETAILS_EVENT, show);
  }, [first]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const at = tabs.findIndex((t) => t.key === tab);
    const next = tabs[(at + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length].key;
    setTab(next);
    document.getElementById(`${id}-${next}-tab`)?.focus();
  }

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Campaign" onKeyDown={onKeyDown} className={TAB_LIST}>
        {tabs.map(({ key, label }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              id={`${id}-${key}-tab`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${id}-${key}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(key)}
              className={tabClass(active)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {tabs.map(({ key, content }) => (
        <div
          key={key}
          id={`${id}-${key}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${key}-tab`}
          hidden={tab !== key}
        >
          {content}
        </div>
      ))}
    </div>
  );
}
