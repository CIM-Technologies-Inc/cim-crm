"use client";

// A filter dropdown that applies as soon as it changes. Without JavaScript the toolbar's
// Apply button still works.
import type { SelectHTMLAttributes } from "react";

import { Select } from "@/components/ui/select";

export function AutoSubmitSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <Select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
