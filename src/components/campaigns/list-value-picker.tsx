"use client";

// Type to find a list value (migration 32). Typing shows the values whose names match, those
// that start with what was typed first. New values are not added here: the Marketing Director
// adds them on Settings & Lists (product owner's decision 2026-12-28, OD-57).
//
// Keyboard: Up and Down move through the options, Enter picks, Escape closes (ARIA
// combobox pattern with a listbox).
import { useId, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";

import { controlClass } from "@/components/ui/select";
import type { Choice, NamedItem } from "@/lib/campaigns/campaigns";

const SHOWN = 8;
const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

function findMatches(choices: Choice[], query: string): Choice[] {
  const q = query.trim().toLowerCase();
  const n = normalise(query);
  if (!q) return choices;
  return choices
    .filter((c) => c.name.toLowerCase().includes(q) || (n && normalise(c.name).includes(n)))
    .sort(
      (a, b) =>
        Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)),
    );
}

/** The search box itself. `onPick` gets the chosen value. */
export function ValueSearch({
  id,
  noun,
  choices,
  placeholder,
  describedBy,
  invalid,
  displayValue,
  onPick,
  inputClassName = "",
}: {
  id?: string;
  noun: string;
  choices: Choice[];
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  /** Shown in the box while it is not being typed in (the chosen value). */
  displayValue?: string;
  onPick: (item: NamedItem) => void;
  inputClassName?: string;
}) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const matches = findMatches(choices, query).slice(0, SHOWN);
  const typed = query.trim();
  const none = open && typed.length > 0 && matches.length === 0;

  function choose(index: number) {
    const c = matches[index];
    if (!c) return;
    onPick({ id: c.id, name: c.name });
    setQuery("");
    setOpen(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const count = matches.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (count ? (a + 1) % count : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (count ? (a - 1 + count) % count : 0));
    } else if (e.key === "Enter") {
      // Never submits the campaign form from here.
      e.preventDefault();
      if (open && count > 0) choose(active);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  const activeId = open && matches.length > 0 ? `${listId}-${active}` : undefined;

  return (
    <div className="relative">
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        aria-describedby={describedBy}
        aria-invalid={invalid ? true : undefined}
        autoComplete="off"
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
        }}
        onKeyDown={onKeyDown}
        className={`${controlClass} ${inputClassName}`}
      />
      {open && matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${noun} choices`}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-card py-1 text-sm shadow-lg"
        >
          {matches.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 text-ink ${i === active ? "bg-brand-soft" : ""}`}
            >
              {c.name}
            </li>
          ))}
        </ul>
      )}
      {none && (
        <p role="status" className="mt-1 text-[13px] text-muted">
          No {noun} matches &ldquo;{typed}&rdquo;.
        </p>
      )}
    </div>
  );
}

/** One value (Brand, Campaign type): the search box, with a clear button once chosen. */
export function SingleValuePicker({
  id,
  name,
  noun,
  choices,
  current,
  placeholder,
  describedBy,
  invalid,
  onChanged,
}: {
  id: string;
  name: string;
  noun: string;
  choices: Choice[];
  current: NamedItem | null;
  placeholder: string;
  describedBy?: string;
  invalid?: boolean;
  onChanged: () => void;
}) {
  const [value, setValue] = useState<NamedItem | null>(current);
  const retired = value !== null && !choices.some((c) => c.id === value.id);
  return (
    <div className="relative">
      <input type="hidden" name={name} value={value?.id ?? ""} />
      <ValueSearch
        id={id}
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
