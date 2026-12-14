import type { Metadata } from "next";

import { InProgressPage } from "@/components/shell/in-progress-page";
import { MODULES } from "@/config/modules";

export const metadata: Metadata = { title: "Roles & Permissions | MOMS" };

// Roles & Permissions (view only): built in Slice C.
export default function RolesPage() {
  return <InProgressPage module={MODULES.find((m) => m.key === "admin_roles")!} />;
}
