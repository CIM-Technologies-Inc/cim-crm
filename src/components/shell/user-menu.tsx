// The signed-in user's card at the bottom of the sidebar: initials, name, position and Sign out
// (kickoff §8.5). The position (job title) says who they are; the role (access) shows on
// hover and is read out to screen readers. In the icons-only sidebar it stacks to initials and
// the Sign out icon.
import { LogOut } from "lucide-react";

import { signOut } from "@/lib/auth/actions";

import { FULL_ONLY, RAIL_STACK } from "./rail-classes";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export function UserMenu({
  name,
  position,
  roleName,
}: {
  name: string;
  position: string | null;
  roleName: string | null;
}) {
  const role = roleName ?? "No role";
  const shown = position ?? role;
  return (
    <div className={`flex items-center gap-2.5 px-1 ${RAIL_STACK}`}>
      <span
        title={`${name} · ${shown} · Role: ${role}`}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-active text-xs font-semibold text-brand-dark"
      >
        <span aria-hidden="true">{initials(name)}</span>
      </span>
      <p className={`min-w-0 flex-1 ${FULL_ONLY}`} title={`Role: ${role}`}>
        <span className="sr-only">Signed in as </span>
        <span className="block truncate text-sm font-semibold text-ink">{name}</span>
        <span className="sr-only">, </span>
        <span className="block truncate text-xs text-muted">{shown}</span>
        <span className="sr-only">, role: {role}</span>
      </p>
      {/* data-leaves-page: a page with unsaved changes asks first (UnsavedChangesGuard). */}
      <form action={signOut} data-leaves-page>
        <button
          type="submit"
          title="Sign out"
          className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-sidebar-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand lg:size-8"
        >
          <LogOut className="size-[18px]" aria-hidden="true" />
          <span className="sr-only">Sign out</span>
        </button>
      </form>
    </div>
  );
}
