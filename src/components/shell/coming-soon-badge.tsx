// "Coming soon" badge: the words carry the meaning, not the colour (kickoff §8.3).
export function ComingSoonBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-line bg-surface font-medium text-muted ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      Coming soon
    </span>
  );
}
