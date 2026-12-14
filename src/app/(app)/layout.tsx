import { AppShell } from "@/components/shell/app-shell";

// Layout for every signed-in page. Until sign-in is built (Slice C) the shell is a preview:
// no user is known, so permissions are empty and only modules that need no permission show.
// These pages are NOT protected yet; the proxy and server checks arrive in Slice C.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell
      permissions={[]}
      userArea={<span className="text-white/80">Preview: sign-in is not built yet</span>}
    >
      {children}
    </AppShell>
  );
}
