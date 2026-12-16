// A small coloured dot next to a status word. The word carries the meaning (kickoff §8.3).
const COLORS = {
  ok: "bg-status-ok",
  warn: "bg-status-warn",
  off: "bg-status-off",
} as const;

export function StatusDot({ tone, children }: { tone: keyof typeof COLORS; children: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${COLORS[tone]}`} />
      {children}
    </span>
  );
}
