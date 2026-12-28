import { cookies } from "next/headers";
import { Suspense } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { UserMenu } from "@/components/shell/user-menu";
import { SIDEBAR_COOKIE, type SidebarRail } from "@/config/app";
import { getCurrentUser } from "@/lib/authorization/server";

// Layout for every signed-in page. The session is checked on the server here (not only in
// the proxy): signed-out users, users with a temporary password and reset-link sessions are
// redirected before any page content is sent. Navigation shows only what the user's
// permissions allow; each admin page checks its permission again on the server.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<ShellLoading />}>
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}

async function SignedInShell({ children }: { children: React.ReactNode }) {
  // Loaded once per request; the page's permission check reuses the same result.
  const user = await getCurrentUser();
  const saved = (await cookies()).get(SIDEBAR_COOKIE)?.value;
  const rail: SidebarRail = saved === "yes" || saved === "no" ? saved : "auto";
  return (
    <AppShell
      permissions={user.permissions}
      initialRail={rail}
      userArea={
        <UserMenu name={user.displayName} position={user.position} roleName={user.roleName} />
      }
    >
      {children}
    </AppShell>
  );
}

function ShellLoading() {
  return (
    <div className="flex min-h-screen">
      <div className="hidden shrink-0 border-r border-sidebar-line bg-sidebar lg:block lg:w-16 xl:w-64" />
      <p className="flex-1 bg-card p-7 text-sm text-muted" role="status">
        Loading…
      </p>
    </div>
  );
}
