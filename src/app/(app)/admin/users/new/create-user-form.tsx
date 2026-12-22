"use client";

// Create user form and the one-time temporary password screen (kickoff §7.4, OD-12).
// The password lives only in this component's state: leaving or reloading the page drops it.
import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import {
  FormMessage,
  RequiredLegend,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/forms/form-fields";
import { TemporaryPasswordPanel } from "@/components/users/temporary-password-panel";
import { buttonClass } from "@/components/ui/button";
import {
  DISPLAY_NAME_MAX,
  newUserErrors,
  readNewUser,
  type NewUserFieldErrors,
} from "@/lib/users/validation";

import { createUser, type CreateUserState } from "./actions";

const FIELD_ORDER = ["email", "displayName", "roleId"] as const;

export function CreateUser({ roles }: { roles: readonly { id: string; name: string }[] }) {
  // A new key starts a fresh form (and forgets the last password) for "Create another user".
  const [round, setRound] = useState(0);
  return <CreateUserForm key={round} roles={roles} onAnother={() => setRound((r) => r + 1)} />;
}

function CreateUserForm({
  roles,
  onAnother,
}: {
  roles: readonly { id: string; name: string }[];
  onAnother: () => void;
}) {
  const [state, formAction, pending] = useActionState<CreateUserState, FormData>(createUser, {});
  const [clientErrors, setClientErrors] = useState<NewUserFieldErrors>();

  if (state.created) return <Created created={state.created} onAnother={onAnother} />;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const errors = newUserErrors(readNewUser(new FormData(event.currentTarget)));
    const first = FIELD_ORDER.find((f) => errors[f]);
    if (first) {
      event.preventDefault();
      setClientErrors(errors);
      event.currentTarget.querySelector<HTMLElement>(`#${first}`)?.focus();
      return;
    }
    setClientErrors(undefined);
  }

  const fieldErrors = clientErrors ?? state.fieldErrors;

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="max-w-lg space-y-4">
      <RequiredLegend />
      {state.error && !clientErrors && <FormMessage tone="error">{state.error}</FormMessage>}
      <TextField
        id="email"
        name="email"
        label="Email address"
        type="email"
        autoComplete="off"
        inputMode="email"
        required
        maxLength={254}
        defaultValue={state.values?.email}
        error={fieldErrors?.email}
      />
      <TextField
        id="displayName"
        name="displayName"
        label="Display name"
        hint="The name shown in the system, for example in Change History."
        autoComplete="off"
        required
        maxLength={DISPLAY_NAME_MAX}
        defaultValue={state.values?.displayName}
        error={fieldErrors?.displayName}
      />
      <SelectField
        id="roleId"
        name="roleId"
        label="Role"
        placeholder="Choose a role"
        required
        options={roles.map((r) => ({ value: r.id, label: r.name }))}
        defaultValue={state.values?.roleId}
        error={fieldErrors?.roleId}
      />
      <FormMessage tone="notice">
        A temporary password is generated when you create the user. You will see it once.
      </FormMessage>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <SubmitButton pending={pending} pendingText="Creating…" fullWidth={false}>
          Create user
        </SubmitButton>
        <Link href="/admin/users" className={buttonClass.secondary}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Created({
  created,
  onAnother,
}: {
  created: NonNullable<CreateUserState["created"]>;
  onAnother: () => void;
}) {
  return (
    <div className="max-w-lg space-y-4">
      <FormMessage tone="success">
        {created.displayName} ({created.email}) was created as {created.roleName}.
      </FormMessage>

      <TemporaryPasswordPanel password={created.temporaryPassword} />

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <Link href="/admin/users" className={buttonClass.primary}>
          Back to Users
        </Link>
        <button type="button" onClick={onAnother} className={buttonClass.secondary}>
          Create another user
        </button>
      </div>
    </div>
  );
}
