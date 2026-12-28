"use client";

// The Lists tab's right-hand side: the chosen list's items, with search, an add row, and
// Rename and Retire on each item; retired items can be shown and restored. The page shows the
// change controls only to people who can change this list (lists.update, or
// lists.update_marketing for the marketing lists); the Server Functions and the database check
// again, including that names and codes are unique in the list. Items are never deleted.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";

import {
  createListItem,
  setListItemRetired,
  updateListItem,
  type ListActionState,
} from "@/app/(app)/admin/settings/actions";
import {
  FieldError,
  FormMessage,
  RequiredLegend,
  RequiredMark,
  SubmitButton,
} from "@/components/forms/form-fields";
import { ChangeHistoryLink } from "@/components/ui/change-history-link";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { controlClass } from "@/components/ui/select";
import { ViewOnlyTag } from "@/components/ui/view-only-tag";

export interface ListView {
  key: string;
  name: string;
  description: string | null;
  activeCount: number;
  retiredCount: number;
  items: {
    id: string;
    name: string;
    code: string | null;
    status: "active" | "retired";
    retired_at: string | null;
  }[];
}
type Item = ListView["items"][number];

const NAME_MAX = 100;
const CODE_MAX = 20;
const small = `${buttonClass.secondary} h-8 px-3 text-[13px]`;

export function listCounts(list: Pick<ListView, "activeCount" | "retiredCount">): string {
  if (list.activeCount + list.retiredCount === 0) return "No items yet";
  const active = `${list.activeCount} active`;
  return list.retiredCount > 0 ? `${active} · ${list.retiredCount} retired` : active;
}

export function ListItemsPanel({
  list,
  canUpdate,
  historyHref,
}: {
  list: ListView;
  canUpdate: boolean;
  /** Link to the list changes in Change History, when the user may see it. */
  historyHref: string | null;
}) {
  const [query, setQuery] = useState("");
  const [showRetired, setShowRetired] = useState(false);
  const [status, setStatus] = useState("");
  const titleId = useId();
  const searchId = useId();

  const q = query.trim().toLowerCase();
  const matches = (i: Item) =>
    !q || i.name.toLowerCase().includes(q) || (i.code ?? "").toLowerCase().includes(q);
  const active = list.items.filter((i) => i.status === "active" && matches(i));
  const retired = list.items.filter((i) => i.status === "retired" && matches(i));
  const total = list.items.length;

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-xl border border-line bg-card shadow-sm"
    >
      <div className="border-b border-line px-5 py-4">
        <h2 id={titleId} className="font-heading text-lg font-semibold text-ink">
          {list.name}
        </h2>
        <p className="text-[13px] text-muted">{listCounts(list)}</p>
        {list.description && <p className="mt-1 text-sm text-ink/80">{list.description}</p>}
      </div>

      <div className="space-y-4 px-5 py-4">
        {canUpdate ? (
          <AddItemForm key={list.retiredCount} list={list} onDone={setStatus} />
        ) : (
          <ViewOnlyTag meaning="Your role can view lists but not change them." />
        )}

        {total > 0 && (
          <div className="relative">
            <label htmlFor={searchId} className="sr-only">
              Search {list.name}
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${list.name.toLowerCase()} by name or code`}
              autoComplete="off"
              className={`${controlClass} pl-9`}
            />
          </div>
        )}

        <p role="status" className="sr-only">
          {status}
        </p>

        {total === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
            {canUpdate ? "No items yet. Add the first one above." : "No items yet."}
          </p>
        ) : active.length === 0 ? (
          <p className="text-sm text-muted">
            {q ? `No active items match \u201c${query.trim()}\u201d.` : "No active items."}
          </p>
        ) : (
          // On tablets and wider the items scroll inside the card, so the add form and the
          // search box stay in view; on phones the page itself scrolls.
          <div
            role="region"
            aria-label={`Active items in ${list.name}, scrollable`}
            tabIndex={0}
            className="rounded-lg border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:max-h-[max(18rem,calc(100dvh-30rem))] md:overflow-y-auto md:overscroll-contain"
          >
            <ul aria-label={`Active items in ${list.name}`} className="divide-y divide-line-soft">
              {active.map((item) => (
                <ActiveItem
                  key={item.id}
                  item={item}
                  listName={list.name}
                  canUpdate={canUpdate}
                  onDone={setStatus}
                />
              ))}
            </ul>
          </div>
        )}

        {list.retiredCount > 0 && (
          <div className="space-y-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-ink">
              <input
                type="checkbox"
                checked={showRetired}
                onChange={(e) => setShowRetired(e.target.checked)}
                className="size-4 accent-brand"
              />
              Show retired items ({list.retiredCount})
            </label>
            {showRetired &&
              (retired.length === 0 ? (
                <p className="text-sm text-muted">No retired items match.</p>
              ) : (
                <ul
                  aria-label={`Retired items in ${list.name}`}
                  className="divide-y divide-line-soft rounded-lg border border-line bg-surface md:max-h-72 md:overflow-y-auto md:overscroll-contain"
                >
                  {retired.map((item) => (
                    <RetiredItem
                      key={item.id}
                      item={item}
                      canUpdate={canUpdate}
                      onDone={setStatus}
                    />
                  ))}
                </ul>
              ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-[13px] text-muted">
        <p>Items are never deleted. A retired item can be restored.</p>
        {historyHref && <ChangeHistoryLink href={historyHref} />}
      </div>
    </section>
  );
}

function ItemName({ item }: { item: Item }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="break-words font-medium text-ink">{item.name}</span>
      {item.code && (
        <span className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-[12px] text-muted ring-1 ring-line">
          {item.code}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------------------
// The name and code fields, shared by Add and Rename.
// ---------------------------------------------------------------------------------------
function ItemFields({
  state,
  defaults,
  autoFocus = false,
}: {
  state: ListActionState;
  defaults?: { name: string; code: string | null };
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
      <div className="space-y-1.5">
        <label htmlFor={`${id}-name`} className="block text-sm font-medium text-ink">
          Name
          <RequiredMark />
        </label>
        <input
          id={`${id}-name`}
          name="name"
          defaultValue={defaults?.name}
          required
          maxLength={NAME_MAX}
          autoComplete="off"
          autoFocus={autoFocus}
          aria-invalid={state.nameError ? true : undefined}
          aria-describedby={state.nameError ? `${id}-name-error` : undefined}
          className={controlClass}
        />
        <FieldError id={`${id}-name-error`} error={state.nameError} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-code`} className="block text-sm font-medium text-ink">
          Code
        </label>
        <input
          id={`${id}-code`}
          name="code"
          defaultValue={defaults?.code ?? ""}
          maxLength={CODE_MAX}
          autoComplete="off"
          aria-invalid={state.codeError ? true : undefined}
          aria-describedby={state.codeError ? `${id}-code-error` : undefined}
          className={controlClass}
        />
        <FieldError id={`${id}-code-error`} error={state.codeError} />
      </div>
    </div>
  );
}

interface AddState extends ListActionState {
  /** What was typed, kept on the form when adding fails. */
  values?: { name: string; code: string };
}

/**
 * Add an item. When adding fails, what was typed stays in the fields. When the name belongs
 * to a retired item, it says so and offers to restore that item instead.
 */
// Keyed by the retired count: it starts again after a restore or retire, so an old message
// does not stay.
function AddItemForm({ list, onDone }: { list: ListView; onDone: (message: string) => void }) {
  const [state, formAction, pending] = useActionState(
    async (prev: AddState, formData: FormData): Promise<AddState> => {
      const result = await createListItem(list.key, prev, formData);
      if (result.done) return result;
      return {
        ...result,
        values: {
          name: String(formData.get("name") ?? ""),
          code: String(formData.get("code") ?? ""),
        },
      };
    },
    {},
  );
  const typed = state.values?.name.trim().toLowerCase() ?? "";
  const retiredMatch = state.nameError
    ? list.items.find((i) => i.status === "retired" && i.name.toLowerCase() === typed)
    : undefined;
  const shown: ListActionState = retiredMatch
    ? {
        ...state,
        nameError: `${retiredMatch.name} is retired in this list. Restore it instead of adding it again.`,
      }
    : state;

  return (
    <form
      action={formAction}
      aria-label={`Add an item to ${list.name}`}
      className="space-y-3 rounded-lg bg-surface p-3"
    >
      <RequiredLegend />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <ItemFields state={shown} defaults={state.values} />
        </div>
        <div className="sm:pt-[26px]">
          <SubmitButton pending={pending} pendingText="Adding…" fullWidth={false}>
            Add
          </SubmitButton>
        </div>
      </div>
      {retiredMatch && <RestoreRetired key={retiredMatch.id} item={retiredMatch} onDone={onDone} />}
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      {state.done && <FormMessage tone="success">{state.done}</FormMessage>}
    </form>
  );
}

/** "Restore Autodesk", offered by the add form when the name is a retired item's. */
function RestoreRetired({ item, onDone }: { item: Item; onDone: (message: string) => void }) {
  const [state, restore, pending] = useActionState(async () => {
    const result = await setListItemRetired(item.id, false);
    if (result.done) onDone(`${item.name} restored.`);
    return result;
  }, {});
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => startTransition(() => restore())}
        disabled={pending}
        className={`${small} disabled:cursor-wait`}
      >
        {pending ? "Restoring…" : `Restore ${item.name}`}
      </button>
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// An active item: Rename opens the fields in place; Retire asks first.
// ---------------------------------------------------------------------------------------
function ActiveItem({
  item,
  listName,
  canUpdate,
  onDone,
}: {
  item: Item;
  listName: string;
  canUpdate: boolean;
  onDone: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  const [editState, editAction, editPending] = useActionState(
    async (prev: ListActionState, formData: FormData) => {
      const result = await updateListItem(item.id, prev, formData);
      if (result.done) {
        setEditing(false);
        onDone(result.done);
      }
      return result;
    },
    {},
  );
  const [retireState, retire, retirePending] = useActionState(async () => {
    const result = await setListItemRetired(item.id, true);
    if (result.done) {
      setConfirming(false);
      onDone(`${item.name} retired.`);
    }
    return result;
  }, {});

  // Back on the Rename button after saving or cancelling, so keyboard users keep their place.
  useEffect(() => {
    if (wasEditing.current && !editing) renameButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (editing) {
    return (
      <li className="p-3">
        <form action={editAction} className="space-y-3">
          <RequiredLegend />
          <ItemFields state={editState} defaults={item} autoFocus />
          {editState.error && <FormMessage tone="error">{editState.error}</FormMessage>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton pending={editPending} pendingText="Saving…" fullWidth={false}>
              Save
            </SubmitButton>
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={editPending}
              className={buttonClass.secondary}
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <ItemName item={item} />
      {canUpdate && (
        <div className="flex shrink-0 gap-2">
          <button
            ref={renameButton}
            type="button"
            onClick={() => setEditing(true)}
            className={small}
            aria-label={`Rename ${item.name}`}
          >
            Rename
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={small}
            aria-label={`Retire ${item.name}`}
          >
            Retire
          </button>
        </div>
      )}
      {!confirming && retireState.error && (
        <div className="w-full">
          <FormMessage tone="error">{retireState.error}</FormMessage>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        title={`Retire ${item.name}`}
        confirmLabel="Retire"
        pendingLabel="Retiring…"
        pending={retirePending}
        onConfirm={() => startTransition(() => retire())}
        onClose={() => setConfirming(false)}
      >
        <p>
          Retire <strong>{item.name}</strong> from {listName}?
        </p>
        <p className="text-muted">
          It is kept, not deleted, and can be restored later. The change is recorded in Change
          History.
        </p>
        {retireState.error && <FormMessage tone="error">{retireState.error}</FormMessage>}
      </ConfirmDialog>
    </li>
  );
}

// ---------------------------------------------------------------------------------------
// A retired item, with Restore.
// ---------------------------------------------------------------------------------------
function RetiredItem({
  item,
  canUpdate,
  onDone,
}: {
  item: Item;
  canUpdate: boolean;
  onDone: (message: string) => void;
}) {
  const [state, restore, pending] = useActionState(async () => {
    const result = await setListItemRetired(item.id, false);
    if (result.done) onDone(`${item.name} restored.`);
    return result;
  }, {});

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <div className="min-w-0 space-y-0.5">
        <ItemName item={item} />
        {item.retired_at && (
          <p className="text-[13px] text-muted">
            Retired <LocalDateTime value={item.retired_at} />
          </p>
        )}
      </div>
      {canUpdate && (
        <button
          type="button"
          onClick={() => startTransition(() => restore())}
          disabled={pending}
          className={`${small} disabled:cursor-wait`}
          aria-label={`Restore ${item.name}`}
        >
          {pending ? "Restoring…" : "Restore"}
        </button>
      )}
      {state.error && (
        <div className="w-full">
          <FormMessage tone="error">{state.error}</FormMessage>
        </div>
      )}
    </li>
  );
}
