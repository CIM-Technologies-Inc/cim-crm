// Placeholder for a page body while its data and permission check load. Fixed shapes only
// (no time or random values), so it can be part of the prerendered page.
export function ContentLoading({
  rows = 4,
  label = "Loading…",
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div role="status" className="max-w-5xl space-y-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
      ))}
    </div>
  );
}
