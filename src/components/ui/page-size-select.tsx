"use client";

// "Rows per page": moves to the same list with the new size, from page 1. The addresses
// are worked out on the server, so this only picks one.
import { useRouter } from "next/navigation";
import { useId } from "react";

import { Select } from "./select";

export function PageSizeSelect({
  value,
  hrefs,
}: {
  value: number;
  /** The address for each size, in the order shown. */
  hrefs: { size: number; href: string }[];
}) {
  const router = useRouter();
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="whitespace-nowrap text-[13px] text-muted">
        Rows per page
      </label>
      <div className="w-[5.25rem]">
        <Select
          id={id}
          value={value}
          onChange={(e) => {
            const next = hrefs.find((h) => h.size === Number(e.target.value));
            if (next) router.push(next.href, { scroll: false });
          }}
        >
          {hrefs.map((h) => (
            <option key={h.size} value={h.size}>
              {h.size}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
