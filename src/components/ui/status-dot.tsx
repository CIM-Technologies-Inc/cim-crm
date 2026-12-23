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

const PILL = {
  ok: "border-status-ok/40 bg-status-ok/10",
  warn: "border-status-warn/50 bg-status-warn/10",
  off: "border-line-strong bg-surface",
} as const;

/** The same status as a pill, for a page heading. The text stays ink for contrast. */
export function StatusPill({ tone, children }: { tone: keyof typeof COLORS; children: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium text-ink ${PILL[tone]}`}
    >
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${COLORS[tone]}`} />
      {children}
    </span>
  );
}
