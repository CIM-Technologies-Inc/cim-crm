"use client";

// The Roles & Permissions editor (migration 21, OD-2): the chosen role's details and its
// permissions as tick boxes. Ticking changes a draft only; Save shows what will be added and
// removed, and saves the whole set in one go. Also: edit the name and description, retire or
// restore the role, its history with "restore the permissions from before this change", and
// adding a role. The page shows the change controls only with roles.update; the Server
// Functions and the database check again, with the own-role and last-Administrator rules.
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, History, Plus, TriangleAlert, X } from "lucide-react";

import {
  createRole,
  restoreRolePermissions,
  saveRolePermissions,
  setRoleRetired,
  updateRole,
  type RoleActionState,
} from "@/app/(app)/admin/roles/actions";
import {
  FieldError,
  FormMessage,
  RequiredLegend,
  RequiredMark,
  SubmitButton,
} from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { controlClass } from "@/components/ui/select";
import { StatusDot } from "@/components/ui/status-dot";
import { ViewOnlyTag } from "@/components/ui/view-only-tag";
import { EVENT_GROUPS } from "@/lib/audit/events";

export interface EditableRole {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isCustom: boolean;
  version: string;
  userCount: number;
  granted: string[];
}

export interface PermissionGroupView {
  module: string;
  label: string;
  permissions: { key: string; label: string; description: string }[];
}

export interface RoleHistoryView {
  id: string;
  occurredAt: string;
  action: string;
  detail: string | null;
  actorName: string | null;
  canRestore: boolean;
}

const NAME_MAX = 100;
const DESCRIPTION_MAX = 300;
const small = `${buttonClass.secondary} h-8 px-3 text-[13px]`;

/** Permissions that give Administrator powers: adding one to a role asks for extra care. */
const POWERFUL = new Set([
  "users.create",
  "users.update",
  "users.deactivate",
  "roles.assign",
  "roles.update",
  "settings.update",
]);

const EVENT_LABELS = new Map<string, string>(
  EVENT_GROUPS.flatMap((g) => g.events.map((e) => [e.key, e.label] as const)),
);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function RoleEditor({
  role,
  groups,
  canUpdate,
  isOwnRole,
  history,
  historyTotal,
  historyHref,
  usersHref,
}: {
  role: EditableRole;
  groups: PermissionGroupView[];
  canUpdate: boolean;
  isOwnRole: boolean;
  history: RoleHistoryView[] | null;
  historyTotal: number;
  /** Link to the role changes in Change History, when the user may see it. */
  historyHref: string | null;
  /** Link to the users on this role, when the user may see them. */
  usersHref: string | null;
}) {
  const titleId = useId();
  const [status, setStatus] = useState("");
  const [editingDetails, setEditingDetails] = useState(false);

  // The draft of ticked permissions. It starts again from the saved set whenever the role
  // comes back from the server with a new version (after any save, here or elsewhere).
  const [draft, setDraft] = useState(() => new Set(role.granted));
  const [seenVersion, setSeenVersion] = useState(role.version);
  if (seenVersion !== role.version) {
    setSeenVersion(role.version);
    setDraft(new Set(role.granted));
  }

  const saved = new Set(role.granted);
  const allKeys = groups.flatMap((g) => g.permissions);
  const labelOf = new Map(allKeys.map((p) => [p.key, p.label]));
  const added = allKeys.filter((p) => draft.has(p.key) && !saved.has(p.key)).map((p) => p.key);
  const removed = allKeys.filter((p) => !draft.has(p.key) && saved.has(p.key)).map((p) => p.key);
  const changes = added.length + removed.length;

  const editable = canUpdate && role.isActive && !isOwnRole;
  const toggle = (key: string, on: boolean) =>
    setDraft((d) => {
      const next = new Set(d);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-xl border border-line bg-card shadow-sm"
    >
      {/* ------------------------------------------------------------ header */}
      <div className="space-y-3 border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="font-heading text-lg font-semibold text-ink">
                {role.name}
              </h2>
              {!role.isActive && <StatusDot tone="off">Retired</StatusDot>}
              {isOwnRole && (
                <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-hover">
                  Your role
                </span>
              )}
            </div>
            <p className="text-[13px] text-muted">
              {usersHref && role.userCount > 0 ? (
                <Link href={usersHref} className="text-brand underline-offset-2 hover:underline">
                  {plural(role.userCount, "user")}
                </Link>
              ) : (
                plural(role.userCount, "user")
              )}{" "}
              · {plural(saved.size, "permission")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canUpdate && !editingDetails && (
              <button type="button" onClick={() => setEditingDetails(true)} className={small}>
                Edit details
              </button>
            )}
            {canUpdate && <RetireRestore role={role} isOwnRole={isOwnRole} onDone={setStatus} />}
            {history && (
              <RoleHistoryPanel
                role={role}
                entries={history}
                total={historyTotal}
                canRestore={editable}
                footer={
                  historyHref && (
                    <Link
                      href={historyHref}
                      className="text-brand underline-offset-2 hover:underline"
                    >
                      See all role changes in Change History
                    </Link>
                  )
                }
              />
            )}
          </div>
        </div>

        {editingDetails ? (
          <DetailsForm
            role={role}
            onClose={(message) => {
              setEditingDetails(false);
              if (message) setStatus(message);
            }}
          />
        ) : (
          <p className={role.description ? "text-sm text-ink/80" : "text-sm text-muted"}>
            {role.description ?? "No description yet."}
          </p>
        )}
      </div>

      <p role="status" className="sr-only">
        {status}
      </p>

      {/* ------------------------------------------------------------ permissions */}
      {(!canUpdate || isOwnRole || !role.isActive) && (
        <div className="px-5 pt-4">
          {!canUpdate ? (
            <ViewOnlyTag meaning="Your role can view roles but not change them." />
          ) : isOwnRole ? (
            <Notice>
              This is your own role, so you can&apos;t change it. Another Administrator, on a
              different role, can.
            </Notice>
          ) : !role.isActive ? (
            <Notice>This role is retired. Restore it to change its permissions.</Notice>
          ) : null}
        </div>
      )}

      {/* On tablets and wider the list scrolls inside the card, so the role's name and
          buttons stay in view; on phones the page itself scrolls. */}
      <div
        role="region"
        aria-label={`Permissions of ${role.name}`}
        tabIndex={0}
        className="space-y-2 px-5 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand md:max-h-[max(20rem,calc(100dvh-24rem))] md:overflow-y-auto md:overscroll-contain"
      >
        {groups.map((g) => (
          <PermissionGroupBox
            key={g.module}
            label={g.label}
            on={g.permissions.filter((p) => draft.has(p.key)).length}
            total={g.permissions.length}
            changed={g.permissions.filter((p) => draft.has(p.key) !== saved.has(p.key)).length}
          >
            <ul className="divide-y divide-line-soft border-t border-line">
              {g.permissions.map((p) => {
                const checked = draft.has(p.key);
                const changed = checked !== saved.has(p.key);
                return (
                  <li key={p.key}>
                    <label
                      className={`flex gap-3 px-3 py-2.5 ${
                        editable ? "cursor-pointer hover:bg-surface/70" : "cursor-default"
                      } ${changed ? "bg-brand-soft/50" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!editable}
                        onChange={(e) => toggle(p.key, e.target.checked)}
                        className="mt-0.5 size-4 shrink-0 accent-brand disabled:opacity-60"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">
                          {p.label}
                          {changed && (
                            <span className="ml-2 text-[12px] font-normal text-brand-hover">
                              {checked ? "will be added" : "will be removed"}
                            </span>
                          )}
                        </span>
                        <span className="block text-[13px] text-muted">{p.description}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </PermissionGroupBox>
        ))}
      </div>

      {/* ------------------------------------------------------------ save bar */}
      {editable && changes > 0 && (
        <SaveBar
          role={role}
          added={added}
          removed={removed}
          labelOf={labelOf}
          draft={draft}
          onDiscard={() => setDraft(new Set(role.granted))}
          onDone={setStatus}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-[13px] text-muted">
        <p>Roles are never deleted. A retired role can be restored.</p>
        {historyHref && (
          <Link href={historyHref} className="text-brand underline-offset-2 hover:underline">
            See role changes in Change History
          </Link>
        )}
      </div>
    </section>
  );
}

// One permission area, closed at first; its summary says how many are on and how many
// unsaved changes it holds, so nothing changed is hidden without a sign.
function PermissionGroupBox({
  label,
  on,
  total,
  changed,
  children,
}: {
  label: string;
  on: number;
  total: number;
  changed: number;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-lg border border-line">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-surface/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <span className="flex-1 text-sm font-semibold text-ink">{label}</span>
        {changed > 0 && (
          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-hover">
            {plural(changed, "change")}
          </span>
        )}
        <span className="text-[13px] tabular-nums text-muted">
          {on} of {total} on
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <fieldset>
        <legend className="sr-only">{label}</legend>
        {children}
      </fieldset>
    </details>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border-l-4 border-line-strong bg-surface px-3 py-2 text-sm text-ink">
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------------------
// Save bar: shows the number of unsaved changes; Save asks first, listing them.
// ---------------------------------------------------------------------------------------
function SaveBar({
  role,
  added,
  removed,
  labelOf,
  draft,
  onDiscard,
  onDone,
}: {
  role: EditableRole;
  added: string[];
  removed: string[];
  labelOf: Map<string, string>;
  draft: Set<string>;
  onDiscard: () => void;
  onDone: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, save, pending] = useActionState(async () => {
    const result = await saveRolePermissions(role.id, [...draft], role.version);
    if (result.done) {
      setConfirming(false);
      onDone(`${role.name}: ${result.done}`);
    }
    return result;
  }, {});
  const changes = added.length + removed.length;
  const powerful = added.filter((k) => POWERFUL.has(k));

  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-brand/40 bg-card/95 px-5 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur">
      <p className="text-sm font-medium text-ink">
        {plural(changes, "unsaved change")}
        {!confirming && state.error && (
          <span className="block font-normal">
            <FormMessage tone="error">{state.error}</FormMessage>
          </span>
        )}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={onDiscard} className={buttonClass.secondary}>
          Discard
        </button>
        <button type="button" onClick={() => setConfirming(true)} className={buttonClass.primary}>
          Save changes…
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Change what ${role.name} can do`}
        confirmLabel="Save changes"
        pendingLabel="Saving…"
        pending={pending}
        onConfirm={() => startTransition(() => save())}
        onClose={() => setConfirming(false)}
      >
        {added.length > 0 && (
          <div>
            <p className="font-medium">Add</p>
            <ul className="list-disc pl-5">
              {added.map((k) => (
                <li key={k}>{labelOf.get(k) ?? k}</li>
              ))}
            </ul>
          </div>
        )}
        {removed.length > 0 && (
          <div>
            <p className="font-medium">Remove</p>
            <ul className="list-disc pl-5">
              {removed.map((k) => (
                <li key={k}>{labelOf.get(k) ?? k}</li>
              ))}
            </ul>
          </div>
        )}
        {powerful.length > 0 && (
          <p className="flex gap-2 rounded-lg border border-status-warn/50 bg-status-warn/10 px-3 py-2 text-ink">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-status-warn" />
            <span>
              This gives {role.name} Administrator powers:{" "}
              {powerful.map((k) => labelOf.get(k) ?? k).join(", ")}.
            </span>
          </p>
        )}
        <p className="text-muted">
          {role.userCount > 0
            ? `Applies to the ${plural(role.userCount, "user")} on this role from their next page load.`
            : "Nobody holds this role yet."}{" "}
          The change is recorded in the history and can be undone there.
        </p>
        {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Name and description fields, shared by Edit details and Add role.
// ---------------------------------------------------------------------------------------
function RoleFields({
  state,
  defaults,
  autoFocus = false,
}: {
  state: RoleActionState;
  defaults?: { name: string; description: string | null };
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <RequiredLegend />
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
        <label htmlFor={`${id}-description`} className="block text-sm font-medium text-ink">
          Description <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${id}-description`}
          name="description"
          defaultValue={defaults?.description ?? ""}
          maxLength={DESCRIPTION_MAX}
          rows={2}
          aria-invalid={state.descriptionError ? true : undefined}
          aria-describedby={state.descriptionError ? `${id}-description-error` : undefined}
          className={`${controlClass} h-auto py-2 sm:h-auto`}
        />
        <FieldError id={`${id}-description-error`} error={state.descriptionError} />
      </div>
    </div>
  );
}

function DetailsForm({
  role,
  onClose,
}: {
  role: EditableRole;
  onClose: (message?: string) => void;
}) {
  const [state, action, pending] = useActionState(
    async (prev: RoleActionState, formData: FormData) => {
      const result = await updateRole(role.id, prev, formData);
      if (result.done) onClose(`${role.name}: ${result.done}`);
      return result;
    },
    {},
  );
  return (
    <form
      action={action}
      aria-label={`Edit ${role.name}`}
      className="space-y-3 rounded-lg bg-surface p-3"
    >
      <RoleFields state={state} defaults={role} autoFocus />
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingText="Saving…" fullWidth={false}>
          Save
        </SubmitButton>
        <button
          type="button"
          onClick={() => onClose()}
          disabled={pending}
          className={buttonClass.secondary}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------
// Retire (asks first) or restore.
// ---------------------------------------------------------------------------------------
function RetireRestore({
  role,
  isOwnRole,
  onDone,
}: {
  role: EditableRole;
  isOwnRole: boolean;
  onDone: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const retire = role.isActive;
  const [state, run, pending] = useActionState(async () => {
    const result = await setRoleRetired(role.id, retire);
    if (result.done) {
      setConfirming(false);
      onDone(`${role.name}: ${result.done}`);
    }
    return result;
  }, {});

  if (retire && isOwnRole) return null;

  if (!retire) {
    return (
      <>
        <button
          type="button"
          onClick={() => startTransition(() => run())}
          disabled={pending}
          className={small}
        >
          {pending ? "Restoring…" : "Restore role"}
        </button>
        {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      </>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setConfirming(true)} className={small}>
        Retire
      </button>
      <ConfirmDialog
        open={confirming}
        title={`Retire ${role.name}`}
        confirmLabel="Retire"
        pendingLabel="Retiring…"
        pending={pending}
        onConfirm={() => startTransition(() => run())}
        onClose={() => setConfirming(false)}
      >
        {role.userCount > 0 ? (
          <p>
            <strong>{plural(role.userCount, "user")}</strong> still{" "}
            {role.userCount === 1 ? "has" : "have"} this role. Move{" "}
            {role.userCount === 1 ? "them" : "them all"} to another role first: a role with users
            can&apos;t be retired.
          </p>
        ) : (
          <p>
            Retire <strong>{role.name}</strong>?
          </p>
        )}
        <p className="text-muted">
          A retired role can&apos;t be given to anyone and grants nothing. It is kept, not deleted,
          and can be restored. The change is recorded in the history.
        </p>
        {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </>
  );
}

// ---------------------------------------------------------------------------------------
// History: a panel sliding in from the right. A native <dialog> opened with showModal():
// focus stays inside, Escape closes it, focus returns to the button.
// ---------------------------------------------------------------------------------------
function RoleHistoryPanel({
  role,
  entries,
  total,
  canRestore,
  footer,
}: {
  role: EditableRole;
  entries: RoleHistoryView[];
  total: number;
  canRestore: boolean;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${buttonClass.ghost} h-8 px-2.5 text-[13px]`}
        aria-label={`${role.name} history, ${plural(total, "entry", "entries")}`}
      >
        <History aria-hidden="true" className="size-4" />
        History ({total})
      </button>

      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={(e) => {
          // A confirmation inside this panel also fires "close"; only our own counts.
          if (e.target === e.currentTarget) setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false); // a click on the dimmed backdrop
        }}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-[min(28rem,100vw)] max-w-none border-l border-line bg-card p-0 text-ink shadow-2xl transition-transform duration-200 ease-out backdrop:bg-ink/30 starting:open:translate-x-full motion-reduce:transition-none"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 id={titleId} className="font-heading text-lg font-semibold">
                {role.name}
              </h2>
              <p className="text-[13px] text-muted">
                History · {plural(total, "change")}
                {total > entries.length && ` · latest ${entries.length} shown`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={`${buttonClass.ghost} size-11 px-0 sm:size-10`}
              aria-label="Close history"
            >
              <X aria-hidden="true" className="size-6" strokeWidth={2.25} />
            </button>
          </div>

          {entries.length === 0 ? (
            <p className="flex-1 px-5 py-6 text-sm text-muted">
              No changes on this screen yet. Changes made by a migration are not listed here.
            </p>
          ) : (
            <ol className="flex-1 overflow-y-auto px-5 py-4">
              {entries.map((e, i) => (
                <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < entries.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute left-[7px] top-5 h-[calc(100%-1rem)] w-px bg-line"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={`mt-1 size-[15px] shrink-0 rounded-full border-2 ${
                      i === 0 ? "border-brand bg-brand" : "border-line-strong bg-card"
                    }`}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-heading text-sm font-semibold">
                      {EVENT_LABELS.get(e.action) ?? e.action}
                    </p>
                    {e.detail && <p className="text-sm text-ink/80">{e.detail}</p>}
                    <p className="text-[13px] text-muted">
                      <LocalDateTime value={e.occurredAt} /> · by {e.actorName ?? "a removed user"}
                    </p>
                    {canRestore && e.canRestore && (
                      <RestorePermissions entry={e} role={role} onRestored={() => setOpen(false)} />
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {footer && <div className="border-t border-line px-5 py-3 text-[13px]">{footer}</div>}
        </div>
      </dialog>
    </>
  );
}

function RestorePermissions({
  entry,
  role,
  onRestored,
}: {
  entry: RoleHistoryView;
  role: EditableRole;
  onRestored: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useActionState(async () => {
    const result = await restoreRolePermissions(entry.id);
    if (result.done) {
      setOpen(false);
      onRestored();
    }
    return result;
  }, {});

  return (
    <div className="space-y-1 pt-1">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={small}
        aria-label={`Restore ${role.name}'s permissions from before this change`}
      >
        Restore from before this
      </button>
      {!open && state.error && <FormMessage tone="error">{state.error}</FormMessage>}

      <ConfirmDialog
        open={open}
        title={`Restore ${role.name}'s permissions`}
        confirmLabel="Restore"
        pendingLabel="Restoring…"
        pending={pending}
        onConfirm={() => startTransition(() => run())}
        onClose={() => setOpen(false)}
      >
        <p>
          Put back the permissions {role.name} had just before this change
          {entry.detail ? <> ({entry.detail})</> : null}?
        </p>
        <p className="text-muted">
          Any later changes to {role.name}&apos;s permissions are replaced too. The restore is
          recorded in the history and can itself be undone.
        </p>
        {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Add role: name, description and, optionally, permissions copied from another role.
// ---------------------------------------------------------------------------------------
export function AddRoleButton({ roles }: { roles: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const copyId = useId();

  const [state, action, pending] = useActionState(
    async (prev: RoleActionState, formData: FormData) => {
      const result = await createRole(prev, formData);
      if (result.roleId) {
        setOpen(false);
        router.push(`/admin/roles?role=${result.roleId}`, { scroll: false });
      }
      return result;
    },
    {},
  );

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFormKey((k) => k + 1); // a fresh, empty form each time
          setOpen(true);
        }}
        className={`${buttonClass.primary} w-full`}
      >
        <Plus aria-hidden="true" className="size-4" />
        Add role
      </button>

      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-lg border border-line bg-card p-0 text-ink shadow-lg backdrop:bg-ink/40"
      >
        <form key={formKey} action={action} className="space-y-4 p-5">
          <h2 id={titleId} className="font-heading text-lg font-semibold">
            Add a role
          </h2>
          <RoleFields state={state} autoFocus />
          <div className="space-y-1.5">
            <label htmlFor={copyId} className="block text-sm font-medium text-ink">
              Start with the permissions of
            </label>
            <select id={copyId} name="copy_from" defaultValue="" className={controlClass}>
              <option value="">No permissions (tick them after adding)</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className={buttonClass.secondary}
            >
              Cancel
            </button>
            <SubmitButton pending={pending} pendingText="Adding…" fullWidth={false}>
              Add role
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
