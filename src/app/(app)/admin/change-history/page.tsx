import type { Metadata } from "next";

import { InProgressPage } from "@/components/shell/in-progress-page";
import { MODULES } from "@/config/modules";

export const metadata: Metadata = { title: "Change History | MOMS" };

// Change History: built in Slice C.
export default function ChangeHistoryPage() {
  return <InProgressPage module={MODULES.find((m) => m.key === "admin_change_history")!} />;
}
