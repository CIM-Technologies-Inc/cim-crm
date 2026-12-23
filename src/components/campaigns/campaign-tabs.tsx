"use client";

// Two tabs on the campaign page: the campaign itself, and its status timeline. Keeps the
// page short: the timeline is one click away instead of under a long page.
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { SHOW_DETAILS_EVENT } from "@/lib/campaigns/format";

type Tab = "details" | "timeline";

export function CampaignTabs({
  details,
  timeline,
  timelineCount,
}: {
  details: ReactNode;
  timeline: ReactNode;
  timelineCount: number;
}) {
  const [tab, setTab] = useState<Tab>("details");
  const id = useId();
  // "Go to this field" links (the submit check, the error summary) switch back to Details.
  useEffect(() => {
    const show = () => setTab("details");
    window.addEventListener(SHOW_DETAILS_EVENT, show);
    return () => window.removeEventListener(SHOW_DETAILS_EVENT, show);
  }, []);
  const tabs: [Tab, string][] = [
    ["details", "Details"],
    ["timeline", `Timeline (${timelineCount})`],
  ];

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: Tab = tab === "details" ? "timeline" : "details";
    setTab(next);
    document.getElementById(`${id}-${next}-tab`)?.focus();
  }

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Campaign"
        onKeyDown={onKeyDown}
        className="flex gap-6 border-b border-line"
      >
        {tabs.map(([key, label]) => {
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
              className={`-mb-px border-b-2 pb-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                active
                  ? "border-brand text-ink"
                  : "border-transparent text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      {tabs.map(([key]) => (
        <div
          key={key}
          id={`${id}-${key}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${key}-tab`}
          hidden={tab !== key}
        >
          {key === "details" ? details : timeline}
        </div>
      ))}
    </div>
  );
}
