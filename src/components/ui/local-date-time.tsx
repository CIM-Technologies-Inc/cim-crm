"use client";

// Shows a date in the reader's own time zone and language settings. The server does not
// know the reader's time zone, so it sends the ISO value and the browser formats it.
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function LocalDateTime({ value, dateOnly = false }: { value: string; dateOnly?: boolean }) {
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const text = inBrowser
    ? new Intl.DateTimeFormat(
        undefined,
        dateOnly ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" },
      ).format(new Date(value))
    : value.slice(0, 10);
  return <time dateTime={value}>{text}</time>;
}
