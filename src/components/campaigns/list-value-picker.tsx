"use client";

// Type to find a list value, or add a new one (migration 30, Marketing's request of
// 2026-12-28). Typing shows the matching values, other names included (typing "fb" finds a
// value once merged with it). When nothing fits, the last option adds what was typed: the
// database first uses the same name or a known other name, and offers similar values
// ("Facebook (Generic) already exists. Use it?") before adding anything. A value added this
// way can be used at once and waits for a list reviewer on Settings & Lists.
//
// Keyboard: Up and Down move through the options, Enter picks, Escape closes (ARIA
// combobox pattern with a listbox).
import { useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";

import {
  addListValue,
  type ListValueMatch,
  type ListValueResult,
} from "@/app/(app)/campaigns/actions";
import { buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/select";
import type { Choice, NamedItem } from "@/lib/campaigns/campaigns";

const SHOWN = 8;
const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

const REASON: Record<string, string> = {
  same: "same name",
  other_name: "another name for it",
  plural: "singular or plural",
  spelling: "similar spelling",
  contains: "similar name",
};

interface Match {
  choice: Choice;
  /** The other name that matched, when the name itself did not. */
  alias: string | null;
}

function findMatches(choices: Choice[], query: string): Match[] {
  const q = query.trim().toLowerCase();
  const n = normalise(query);
  if (!q) return choices.map((choice) => ({ choice, alias: null }));
  const found: Match[] = [];
  for (const choice of choices) {
    if (choice.name.toLowerCase().includes(q) || (n && normalise(choice.name).includes(n))) {
      found.push({ choice, alias: null });
      continue;
    }
    const alias = (choice.aliases ?? []).find(
      (a) => a.toLowerCase().includes(q) || (n && normalise(a).includes(n)),
    );
    if (alias) found.push({ choice, alias });
  }
  // Names that start with what was typed first.
  return found.sort(
    (a, b) =>
      Number(!a.choice.name.toLowerCase().startsWith(q)) -
      Number(!b.choice.name.toLowerCase().startsWith(q)),
  );
}

/**
 * The search box itself. `onPick` gets a value from the list or one just added; `onAdded`
 * lets the caller put an added value into its choices.
 */
export function ValueSearch({
  id,
  listKey,
  noun,
  choices,
  placeholder,
  describedBy,
  invalid,
  displayValue,
  onPick,
  onAdded,
  inputClassName = "",
}: {
  id?: string;
  listKey: string;
  noun: string;
  choices: Choice[];
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  /** Shown in the box while it is not being typed in (the chosen value). */
  displayValue?: string;
  onPick: (item: NamedItem) => void;
  onAdded: (choice: Choice) => void;
  inputClassName?: string;
}) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [similar, setSimilar] = useState<{ name: string; matches: ListValueMatch[] } | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const typed = query.trim();
  const matches = findMatches(choices, query).slice(0, SHOWN);
  const exact = choices.some((c) => c.name.toLowerCase() === typed.toLowerCase());
  const canAdd = typed.length > 0 && typed.length <= 100 && !exact;
  const options = matches.length + (canAdd ? 1 : 0);

  function pick(item: NamedItem, note?: string) {
    onPick(item);
    setQuery("");
    setOpen(false);
    setSimilar(null);
    setMessage(note ? { tone: "ok", text: note } : null);
  }

  function handle(result: ListValueResult, name: string) {
    if (result.error) {
      setMessage({ tone: "error", text: result.error });
      return;
    }
    if (result.result === "similar" && result.matches) {
      setSimilar({ name, matches: result.matches });
      setOpen(false);
      return;
    }
    if (result.id && result.name) {
      const item = { id: result.id, name: result.name };
      if (result.result === "added") {
        onAdded({ ...item, code: null, aliases: [], needsReview: true });
        pick(item, `Added ${result.name}. A list reviewer will check it.`);
      } else if (result.result === "other_name") {
        if (!choices.some((c) => c.id === item.id)) {
          onAdded({ ...item, code: null, aliases: [name], needsReview: false });
        }
        pick(
          item,
          `\u201c${name}\u201d is another name for ${result.name}, so ${result.name} is used.`,
        );
      } else {
        if (!choices.some((c) => c.id === item.id)) {
          onAdded({ ...item, code: null, aliases: [], needsReview: false });
        }
        pick(item, `${result.name} is already on the list, so it is used.`);
      }
    }
  }

  function add(name: string, force: boolean) {
    setMessage(null);
    startTransition(async () => {
      handle(await addListValue(listKey, name, force), name);
    });
  }

  function choose(index: number) {
    if (index < matches.length) pick(matches[index].choice);
    else if (canAdd) add(typed, false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (options ? (a + 1) % options : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (options ? (a - 1 + options) % options : 0));
    } else if (e.key === "Enter") {
      // Never submits the campaign form from here.
      e.preventDefault();
      if (open && options > 0) choose(active);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  const activeId = open && options > 0 ? `${listId}-${active}` : undefined;

  return (
    <div className="relative space-y-2">
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        aria-describedby={describedBy}
        aria-invalid={invalid ? true : undefined}
        autoComplete="off"
        disabled={pending}
        value={open || query ? query : (displayValue ?? "")}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
          setSimilar(null);
          setMessage(null);
        }}
        onKeyDown={onKeyDown}
        className={`${controlClass} ${inputClassName} ${pending ? "cursor-wait opacity-70" : ""}`}
      />
      {open && options > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${noun} choices`}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-card py-1 text-sm shadow-lg"
        >
          {matches.map((m, i) => (
            <li
              key={m.choice.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer flex-wrap items-baseline gap-x-2 px-3 py-2 ${i === active ? "bg-brand-soft" : ""}`}
            >
              <span className="text-ink">{m.choice.name}</span>
              {m.alias && <span className="text-[12px] text-muted">also called {m.alias}</span>}
              {m.choice.needsReview && (
                <span className="text-[12px] text-muted">new, not reviewed yet</span>
              )}
            </li>
          ))}
          {canAdd && (
            <li
              id={`${listId}-${matches.length}`}
              role="option"
              aria-selected={active === matches.length}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(matches.length)}
              onMouseEnter={() => setActive(matches.length)}
              className={`flex cursor-pointer items-center gap-2 border-t border-line-soft px-3 py-2 font-medium text-brand ${active === matches.length ? "bg-brand-soft" : ""}`}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add &ldquo;{typed}&rdquo; as a new {noun}
            </li>
          )}
        </ul>
      )}
      {similar && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-status-warn bg-status-warn/10 p-3 text-sm text-ink"
        >
          <p>
            {similar.matches.length === 1 ? "A similar " : "Similar "}
            {noun}
            {similar.matches.length === 1 ? " already exists" : "s already exist"}. Use{" "}
            {similar.matches.length === 1 ? "it" : "one"} instead?
          </p>
          <div className="flex flex-wrap gap-2">
            {similar.matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  const item = { id: m.id, name: m.name };
                  if (!choices.some((c) => c.id === m.id)) {
                    onAdded({ ...item, code: null, aliases: [], needsReview: false });
                  }
                  pick(item);
                }}
                className={`${buttonClass.primary} h-9 px-3 text-[13px]`}
              >
                Use {m.name}
                {REASON[m.reason] && (
                  <span className="font-normal opacity-80"> ({REASON[m.reason]})</span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => add(similar.name, true)}
              disabled={pending}
              className={`${buttonClass.secondary} h-9 px-3 text-[13px]`}
            >
              Add &ldquo;{similar.name}&rdquo; anyway
            </button>
          </div>
        </div>
      )}
      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`text-[13px] ${message.tone === "error" ? "text-danger" : "text-muted"}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

/** One value (Brand, Campaign type): the search box, with a clear button once chosen. */
export function SingleValuePicker({
  id,
  name,
  listKey,
  noun,
  choices: initialChoices,
  current,
  placeholder,
  describedBy,
  invalid,
  onChanged,
}: {
  id: string;
  name: string;
  listKey: string;
  noun: string;
  choices: Choice[];
  current: NamedItem | null;
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  onChanged: () => void;
}) {
  const [choices, setChoices] = useState(initialChoices);
  const [value, setValue] = useState<NamedItem | null>(current);
  const retired = value && !choices.some((c) => c.id === value.id);
  return (
    <div className="relative">
      <input type="hidden" name={name} value={value?.id ?? ""} />
      <ValueSearch
        id={id}
        listKey={listKey}
        noun={noun}
        choices={choices}
        placeholder={value ? value.name : placeholder}
        inputClassName={value ? "pr-10" : ""}
        describedBy={describedBy}
        invalid={invalid}
        displayValue={value ? `${value.name}${retired ? " (retired)" : ""}` : ""}
        onPick={(item) => {
          setValue(item);
          onChanged();
        }}
        onAdded={(c) =>
          setChoices((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]))
        }
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue(null);
            onChanged();
          }}
          className="absolute right-1.5 top-[0.3rem] inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-brand sm:top-1"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Clear {noun}</span>
        </button>
      )}
    </div>
  );
}
