import type { Metadata } from "next";

import { InProgressPage } from "@/components/shell/in-progress-page";
import { MODULES } from "@/config/modules";

export const metadata: Metadata = { title: "Users | MOMS" };

// User Management: built in Slice C.
export default function UsersPage() {
  return <InProgressPage module={MODULES.find((m) => m.key === "admin_users")!} />;
}
