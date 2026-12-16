// Shown in a page's body when the signed-in user does not hold the permission it needs.
// It says only that access is missing: no details about the page's data or other roles.
// The page renders its own header, so the title shows before the permission check ends.
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { HOME_PAGE } from "@/lib/auth/paths";

export function NoAccess() {
  return (
    <div className="max-w-3xl space-y-3 border-y border-line py-6">
      <h2 className="font-heading text-base font-semibold text-ink">
        You don&apos;t have access to this page
      </h2>
      <p className="text-sm text-muted">
        Your role does not include this page. If you need it for your work, ask an administrator.
      </p>
      <Link href={HOME_PAGE} className={buttonClass.secondary}>
        Back to Home
      </Link>
    </div>
  );
}
