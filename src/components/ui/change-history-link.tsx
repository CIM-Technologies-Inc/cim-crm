// The one way to point from a screen to its full record: "See all in Change History ›".
// Shown only when the person may see Change History (the caller passes no href otherwise).
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function ChangeHistoryLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 text-[13px] font-medium text-brand underline-offset-2 hover:underline"
    >
      See all in Change History
      <ChevronRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}
