// Small pieces shared by the Users list and the user page.
import { LocalDateTime } from "@/components/ui/local-date-time";
import { StatusDot } from "@/components/ui/status-dot";
import type { UserStatus } from "@/lib/users/list";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export function Avatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full bg-sidebar-active font-semibold text-brand-dark ${
        size === "lg" ? "size-11 text-sm" : "size-8 text-xs"
      }`}
    >
      {initials(name)}
    </span>
  );
}

/** Status as a dot plus words, never colour alone (kickoff §8.3). */
export function UserStatusDot({
  user,
}: {
  user: { status: UserStatus; must_change_password: boolean };
}) {
  if (user.status === "deactivated") return <StatusDot tone="off">Deactivated</StatusDot>;
  if (user.must_change_password) return <StatusDot tone="warn">Password not changed</StatusDot>;
  return <StatusDot tone="ok">Active</StatusDot>;
}

export function LastSignIn({ value }: { value: string | null }) {
  return value ? <LocalDateTime value={value} /> : <>Never</>;
}
