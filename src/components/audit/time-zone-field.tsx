"use client";

// Sends the reader's time zone with the Change History search, so "From 3 March" means
// 3 March where the reader is. Before the browser takes over it keeps the current value.
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function TimeZoneField({ fallback }: { fallback: string }) {
  const tz = useSyncExternalStore(
    subscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || fallback,
    () => fallback,
  );
  return <input type="hidden" name="tz" value={tz} />;
}
