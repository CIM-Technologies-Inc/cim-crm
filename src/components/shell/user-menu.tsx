// The signed-in user's card at the bottom of the sidebar: initials, name and Sign out
// (kickoff §8.5).
import { LogOut } from "lucide-react";

import { signOut } from "@/lib/auth/actions";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export function UserMenu({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-card p-2.5">
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand text-[13px] font-semibold text-white"
      >
        {initials(name)}
      </span>
      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={name}>
        {name}
      </p>
      <form action={signOut}>
        <button
          type="submit"
          className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <LogOut className="size-[18px]" aria-hidden="true" />
          <span className="sr-only">Sign out</span>
        </button>
      </form>
    </div>
  );
}
