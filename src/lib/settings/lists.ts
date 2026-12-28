// Editable lists (Settings & Lists, migrations 19 and 30): reads for the Lists tab. list_lists
// checks settings.view or lists.review in the database, and list_items can be read only with
// one of them (RLS). get_list_review needs lists.review or lists.update.
import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface ListItem {
  id: string;
  name: string;
  code: string | null;
  status: "active" | "retired";
  retired_at: string | null;
  /** Added from a form, waiting for a list reviewer (migration 30). */
  needs_review: boolean;
  /** The value this one was merged into, by name (migration 30). */
  merged_into_name: string | null;
  /** Other names: typing one on a form finds this value. */
  aliases: string[];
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

interface ItemRow extends Omit<ListItem, "merged_into_name" | "aliases"> {
  list_key: string;
  merged_into: string | null;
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
  const [lists, items, aliases] = await Promise.all([
    supabase.rpc("list_lists"),
    supabase
      .from("list_items")
      .select("id, list_key, name, code, status, retired_at, needs_review, merged_into")
      .order("name", { ascending: true }),
    supabase.from("list_item_aliases").select("item_id, alias"),
  ]);
  if (lists.error) {
    console.error("list_lists failed:", lists.error.code);
    return null;
  }
  if (items.error) {
    console.error("list_items read failed:", items.error.code);
    return null;
  }

  if (aliases.error) console.error("list_item_aliases read failed:", aliases.error.code);
  const aliasesOf = new Map<string, string[]>();
  for (const a of (aliases.data ?? []) as { item_id: string; alias: string }[]) {
    aliasesOf.set(a.item_id, [...(aliasesOf.get(a.item_id) ?? []), a.alias]);
  }
  const rows = (items.data ?? []) as ItemRow[];
  const nameOf = new Map(rows.map((r) => [r.id, r.name]));

  const byList = new Map<string, ListItem[]>();
  for (const row of rows) {
    const { list_key, merged_into, ...item } = row;
    const group = byList.get(list_key) ?? [];
    group.push({
      ...item,
      merged_into_name: merged_into ? (nameOf.get(merged_into) ?? null) : null,
      aliases: aliasesOf.get(row.id) ?? [],
    });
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

// ---------------------------------------------------------------------------------------
// Review (migration 30): values added from forms, and possible duplicates.
// ---------------------------------------------------------------------------------------
export interface PendingValue {
  id: string;
  name: string;
  added_by: string | null;
  added_at: string;
  /** Up to 5 campaign codes that use it. */
  campaigns: string[];
  campaign_count: number;
}

export interface PossibleDuplicate {
  a: { id: string; name: string };
  b: { id: string; name: string };
  /** same, plural, spelling or contains */
  reason: string;
}

export interface ListReview {
  /** Whether this list takes values from forms and can merge them. */
  mergeable: boolean;
  pending: PendingValue[];
  duplicates: PossibleDuplicate[];
}

/** One list's review, or null if it could not be read. */
export async function fetchListReview(listKey: string): Promise<ListReview | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_list_review", { p_list_key: listKey });
  if (error) {
    console.error("get_list_review failed:", error.code);
    return null;
  }
  return data as ListReview;
}
