// A native <select> with its own chevron and room for it, so the chosen text is never
// covered (v2 UI). Works in server and client components.
import { ChevronDown } from "lucide-react";
import type { SelectHTMLAttributes } from "react";

export const controlClass =
  "block w-full rounded-lg border border-line-strong bg-card px-3 h-11 sm:h-10 text-base sm:text-sm text-ink " +
  "placeholder:text-muted focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 " +
  "focus-visible:outline-brand aria-[invalid=true]:border-danger";

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select
        {...props}
        className={`${controlClass} cursor-pointer appearance-none pr-9 ${className}`}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
      />
    </span>
  );
}
