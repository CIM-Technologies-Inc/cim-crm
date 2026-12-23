// A small "View only" tag for pages and panels the person's role can see but not change.
// It replaces a sentence at the top of the page; hovering shows the full meaning, and screen
// readers hear it.
import { Eye } from "lucide-react";

/** `meaning` is the full sentence, e.g. "Your role can view settings but not change them." */
export function ViewOnlyTag({ meaning }: { meaning: string }) {
  return (
    <span
      title={meaning}
      className="inline-flex w-fit shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-muted"
    >
      <Eye aria-hidden="true" className="size-3.5" />
      View only
      <span className="sr-only">: {meaning}</span>
    </span>
  );
}
