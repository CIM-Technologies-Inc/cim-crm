import type { Metadata } from "next";

import { InProgressPage } from "@/components/shell/in-progress-page";
import { NoAccess } from "@/components/shell/no-access";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";

export const metadata: Metadata = { title: "Users" };

const PAGE = MODULES.find((m) => m.key === "admin_users")!;

// User Management. Checked on the server: hiding the menu item is not enough.
export default async function UsersPage() {
  if (!(await can("users.view"))) return <NoAccess title={PAGE.label} />;
  return <InProgressPage module={PAGE} />;
}
