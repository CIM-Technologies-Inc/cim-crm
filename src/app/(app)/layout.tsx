import { Suspense } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { UserMenu } from "@/components/shell/user-menu";
import { requireActiveUser } from "@/lib/auth/server";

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
  const user = await requireActiveUser();
  return (
    <AppShell permissions={user.permissions} userArea={<UserMenu name={user.displayName} />}>
      {children}
    </AppShell>
  );
}

function ShellLoading() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="h-14 bg-brand-primary" />
      <p className="p-6 text-sm text-muted" role="status">
        Loading…
      </p>
    </div>
  );
}
