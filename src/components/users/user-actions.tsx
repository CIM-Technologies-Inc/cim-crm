"use client";

// The change controls on the user page (kickoff §7.4). The page decides which ones to show
// from the signed-in user's permissions; the Server Functions and the database check again.
// When a change is not possible, the control says why instead of disappearing.
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import {
  changeRole,
  deactivateUser,
  reactivateUser,
  resetTemporaryPassword,
  updateDisplayName,
  updatePosition,
  type ResetPasswordState,
  type UserActionState,
} from "@/app/(app)/admin/users/[id]/actions";
import { FormMessage, SubmitButton, TextField } from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/select";
import { TemporaryPasswordPanel } from "@/components/users/temporary-password-panel";
import { DISPLAY_NAME_MAX, POSITION_MAX } from "@/lib/users/validation";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-3 text-[13px]`;

function Outcome({ state }: { state: UserActionState }) {
  if (state.error) return <FormMessage tone="error">{state.error}</FormMessage>;
  if (state.warning) return <FormMessage tone="error">{state.warning}</FormMessage>;
  if (state.done) return <FormMessage tone="success">{state.done}</FormMessage>;
  return null;
}

/** Why a change is not possible, in place of its button. */
function Unavailable({ children }: { children: string }) {
  return <p className="text-[13px] text-muted">{children}</p>;
}

// ---------------------------------------------------------------------------------------
// Display name and position: edited in place, no confirmation (low impact, shown in Recent
// activity).
// ---------------------------------------------------------------------------------------
function InlineTextEditor({
  id,
  label,
  value,
  canEdit,
  maxLength,
  required = false,
  hint,
  suggestions,
  save,
}: {
  id: string;
  label: string;
  value: string;
  canEdit: boolean;
  maxLength: number;
  required?: boolean;
  hint?: string;
  suggestions?: readonly string[];
  save: (prev: UserActionState, formData: FormData) => Promise<UserActionState>;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const [state, formAction, pending] = useActionState(
    async (prev: UserActionState, formData: FormData) => {
      const result = await save(prev, formData);
      if (result.done) setEditing(false);
      return result;
    },
    {},
  );

  // Back on the Edit button after saving or cancelling, so keyboard users keep their place.
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (!editing) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{value || "Not set"}</span>
          {canEdit && (
            <button
              ref={editButton}
              type="button"
              onClick={() => setEditing(true)}
              className={small}
              aria-label={`Edit ${label.toLowerCase()}, ${value || "not set"}`}
            >
              Edit
            </button>
          )}
        </div>
        {state.done && <Outcome state={state} />}
      </div>
    );
  }

  const listId = suggestions?.length ? `${id}-suggestions` : undefined;
  return (
    <form action={formAction} className="max-w-sm space-y-3">
      <TextField
        id={id}
        name={id}
        label={label}
        hint={hint}
        defaultValue={value}
        maxLength={maxLength}
        required={required}
        hideRequiredMark
        autoFocus
        autoComplete="off"
        list={listId}
        error={state.fieldError}
      />
      {listId && (
        <datalist id={listId}>
          {suggestions?.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {state.error && <Outcome state={state} />}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingText="Saving…" fullWidth={false}>
          Save
        </SubmitButton>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={pending}
          className={buttonClass.secondary}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export function DisplayNameEditor({
  userId,
  name,
  canEdit,
}: {
  userId: string;
  name: string;
  canEdit: boolean;
}) {
  return (
    <InlineTextEditor
      id="displayName"
      label="Display name"
      value={name}
      canEdit={canEdit}
      maxLength={DISPLAY_NAME_MAX}
      required
      save={(prev, formData) => updateDisplayName(userId, prev, formData)}
    />
  );
}

/**
 * Position (migration 27): the job title, information only. It shows the role's name until
 * typed by hand; emptying it goes back to the role's name.
 */
export function PositionEditor({
  userId,
  position,
  roleName,
  canEdit,
  suggestions,
}: {
  userId: string;
  position: string | null;
  roleName: string | null;
  canEdit: boolean;
  suggestions: readonly string[];
}) {
  return (
    <InlineTextEditor
      id="position"
      label="Position"
      value={position ?? ""}
      canEdit={canEdit}
      maxLength={POSITION_MAX}
      hint={
        roleName
          ? `Their job title. Leave it empty to use the role's name (${roleName}), which then changes with the role.`
          : "Their job title."
      }
      suggestions={suggestions}
      save={(prev, formData) => updatePosition(userId, prev, formData)}
    />
  );
}

// ---------------------------------------------------------------------------------------
// Role: choose the new role in a dialog that also confirms the change.
// ---------------------------------------------------------------------------------------
export function RoleChanger({
  userId,
  userName,
  currentRoleId,
  currentRoleName,
  positionFollowsRole,
  roles,
  unavailable,
}: {
  userId: string;
  userName: string;
  currentRoleId: string | null;
  currentRoleName: string | null;
  /** True while the position is the role's name: it changes with the role. */
  positionFollowsRole: boolean;
  /** Active roles the user can be given. */
  roles: { id: string; name: string }[];
  /** Set when the change is not possible: the reason shown instead of the button. */
  unavailable?: string;
}) {
  const [open, setOpen] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [missing, setMissing] = useState(false);
  const [state, dispatch, pending] = useActionState(
    async (prev: UserActionState, formData: FormData) => {
      const result = await changeRole(userId, prev, formData);
      if (result.done) setOpen(false);
      return result;
    },
    {},
  );

  const choices = roles.filter((r) => r.id !== currentRoleId);
  const chosen = choices.find((r) => r.id === roleId);
  const fieldError = missing ? "Choose a role." : open ? state.fieldError : undefined;

  function confirm() {
    const formData = new FormData();
    formData.set("roleId", roleId);
    startTransition(() => dispatch(formData));
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{currentRoleName ?? "No role"}</span>
        {!unavailable && (
          <button
            type="button"
            onClick={() => {
              setRoleId("");
              setMissing(false);
              setOpen(true);
            }}
            className={small}
            aria-label={`Change role, currently ${currentRoleName ?? "no role"}`}
          >
            Change role
          </button>
        )}
      </div>
      {unavailable && <Unavailable>{unavailable}</Unavailable>}
      {!open && <Outcome state={state} />}

      <ConfirmDialog
        open={open}
        title="Change role"
        confirmLabel="Change role"
        pendingLabel="Changing…"
        pending={pending}
        onConfirm={() => (chosen ? confirm() : setMissing(true))}
        onClose={() => setOpen(false)}
      >
        <div className="space-y-1.5">
          <label htmlFor="new-role" className="block font-medium">
            New role for {userName}
          </label>
          <Select
            id="new-role"
            value={roleId}
            onChange={(e) => {
              setRoleId(e.target.value);
              setMissing(false);
            }}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "new-role-error" : undefined}
          >
            <option value="">Choose a role</option>
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          {fieldError && (
            <p id="new-role-error" role="alert" className="text-sm font-medium text-danger">
              <span aria-hidden="true">⚠ </span>
              {fieldError}
            </p>
          )}
        </div>
        <p className="text-muted">
          {chosen
            ? `${userName} changes from ${currentRoleName ?? "no role"} to ${chosen.name}. Their access changes on their next page.`
            : "Their access changes on their next page."}
        </p>
        {chosen && positionFollowsRole && (
          <p className="text-muted">Their position changes to {chosen.name} too.</p>
        )}
        {state.error && open && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Account status: deactivate or reactivate, always confirmed.
// ---------------------------------------------------------------------------------------
export function StatusControl({
  userId,
  userName,
  deactivated,
  unavailable,
}: {
  userId: string;
  userName: string;
  deactivated: boolean;
  unavailable?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<UserActionState>(async () => {
    const result = deactivated ? await reactivateUser(userId) : await deactivateUser(userId);
    if (result.done || result.warning) setOpen(false);
    return result;
  }, {});

  return (
    <div className="space-y-3">
      {unavailable ? (
        <Unavailable>{unavailable}</Unavailable>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={deactivated ? buttonClass.secondary : `${buttonClass.secondary} text-danger`}
        >
          {deactivated ? "Reactivate user" : "Deactivate user"}
        </button>
      )}
      {!open && <Outcome state={state} />}

      <ConfirmDialog
        open={open}
        title={deactivated ? `Reactivate ${userName}?` : `Deactivate ${userName}?`}
        confirmLabel={deactivated ? "Reactivate" : "Deactivate"}
        pendingLabel={deactivated ? "Reactivating…" : "Deactivating…"}
        pending={pending}
        danger={!deactivated}
        onConfirm={() => startTransition(() => dispatch())}
        onClose={() => setOpen(false)}
      >
        {deactivated ? (
          <p>
            They can sign in again with their current password and get the access of their role.
          </p>
        ) : (
          <>
            <p>
              They are signed out on their next page and can no longer sign in. Their records and
              change history are kept.
            </p>
            <p className="text-muted">You can reactivate them later.</p>
          </>
        )}
        {state.error && open && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Reset temporary password: confirmed, then the new password is shown once.
// ---------------------------------------------------------------------------------------
export function PasswordReset({
  userId,
  userName,
  unavailable,
}: {
  userId: string;
  userName: string;
  unavailable?: string;
}) {
  const [open, setOpen] = useState(false);
  // Kept only here, in memory, until "Done" or leaving the page.
  const [password, setPassword] = useState<string | null>(null);
  const [state, dispatch, pending] = useActionState<ResetPasswordState>(async () => {
    const result = await resetTemporaryPassword(userId);
    if (result.temporaryPassword) {
      setPassword(result.temporaryPassword);
      setOpen(false);
    }
    // The password is not kept in the action state.
    return { done: result.done, error: result.error };
  }, {});

  if (password) {
    return (
      <div className="max-w-lg space-y-4 pt-1">
        {state.done && <FormMessage tone="success">{state.done}</FormMessage>}
        <TemporaryPasswordPanel password={password} />
        <button type="button" onClick={() => setPassword(null)} className={buttonClass.secondary}>
          Done, I have handed it over
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {unavailable ? (
        <Unavailable>{unavailable}</Unavailable>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={small}>
          Reset temporary password
        </button>
      )}
      {!open && state.error && <Outcome state={state} />}

      <ConfirmDialog
        open={open}
        title={`Reset ${userName}'s password?`}
        confirmLabel="Reset password"
        pendingLabel="Resetting…"
        pending={pending}
        onConfirm={() => startTransition(() => dispatch())}
        onClose={() => setOpen(false)}
      >
        <p>
          A new temporary password is created and shown to you once. Their current password stops
          working at once, and any session they have open ends on its next page.
        </p>
        <p className="text-muted">They must choose a new password when they next sign in.</p>
        {state.error && open && <FormMessage tone="error">{state.error}</FormMessage>}
      </ConfirmDialog>
    </div>
  );
}
