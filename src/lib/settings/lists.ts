// Editable lists (Settings & Lists, migration 19): reads for the Lists tab. list_lists checks
// settings.view in the database, and list_items can be read only with settings.view (RLS).
import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface ListItem {
  id: string;
  name: string;
  code: string | null;
  status: "active" | "retired";
  retired_at: string | null;
}

export interface EditableList {
  key: string;
  name: string;
  description: string | null;
  activeCount: number;
  retiredCount: number;
  /** Active items first, then retired; each group A to Z. */
  items: ListItem[];
}

interface ListRow {
  key: string;
  name: string;
  description: string | null;
  active_count: number | string;
  retired_count: number | string;
}

interface ItemRow extends ListItem {
  list_key: string;
}

/**
 * Lists kept in the database but not shown until a module uses them. Reasons is for the
 * Leads and Handoffs modules (disqualification, rejection and loss reasons); its values are
 * to be agreed with Marketing then (open-decisions.md, OD-49).
 */
const HIDDEN_LISTS = new Set(["reasons"]);

/** Every shown list with its items, or null if they could not be read. */
export async function fetchLists(): Promise<EditableList[] | null> {
  const supabase = await createClient();
  const [lists, items] = await Promise.all([
    supabase.rpc("list_lists"),
    supabase
      .from("list_items")
      .select("id, list_key, name, code, status, retired_at")
      .order("name", { ascending: true }),
  ]);
  if (lists.error) {
    console.error("list_lists failed:", lists.error.code);
    return null;
  }
  if (items.error) {
    console.error("list_items read failed:", items.error.code);
    return null;
  }

  const byList = new Map<string, ListItem[]>();
  for (const row of (items.data ?? []) as ItemRow[]) {
    const { list_key, ...item } = row;
    const group = byList.get(list_key) ?? [];
    group.push(item);
    byList.set(list_key, group);
  }
  const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

  return ((lists.data ?? []) as ListRow[])
    .filter((l) => !HIDDEN_LISTS.has(l.key))
    .map((l) => ({
      key: l.key,
      name: l.name,
      description: l.description,
      activeCount: Number(l.active_count),
      retiredCount: Number(l.retired_count),
      items: (byList.get(l.key) ?? []).sort(
        (a, b) =>
          Number(a.status === "retired") - Number(b.status === "retired") ||
          collator.compare(a.name, b.name),
      ),
    }));
}
