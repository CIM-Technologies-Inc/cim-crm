"use client";

// Create user form and the one-time temporary password screen (kickoff §7.4, OD-12).
// The password lives only in this component's state: leaving or reloading the page drops it.
import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";
import { Check, Copy } from "lucide-react";

import { FormMessage, SelectField, SubmitButton, TextField } from "@/components/forms/form-fields";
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
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44">
          <SubmitButton pending={pending} pendingText="Creating…">
            Create user
          </SubmitButton>
        </div>
        <Link
          href="/admin/users"
          className="text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
        >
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
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="max-w-lg space-y-4">
      <FormMessage tone="success">
        {created.displayName} ({created.email}) was created as {created.roleName}.
      </FormMessage>

      <div className="space-y-2">
        <p id="temp-password-label" className="text-sm font-medium text-ink">
          Temporary password
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code
            aria-labelledby="temp-password-label"
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-base tracking-wide text-ink select-all"
          >
            {created.temporaryPassword}
          </code>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 py-2 text-sm font-medium text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {copied ? (
              <Check aria-hidden className="size-4 text-brand" />
            ) : (
              <Copy aria-hidden className="size-4" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p role="status" className="sr-only">
          {copied ? "Temporary password copied." : ""}
        </p>
      </div>

      <div className="rounded-lg border-l-4 border-accent bg-accent/10 px-3 py-2 text-sm text-ink">
        <p className="font-semibold">This password is shown only once.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>Give it to the user in person or by chat.</li>
          <li>Never send it in the same message as their email address.</li>
          <li>Delete the chat message after their first sign-in.</li>
          <li>It expires 24 hours from now if they do not sign in and change it.</li>
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/admin/users"
          className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Back to Users
        </Link>
        <button
          type="button"
          onClick={onAnother}
          className="text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
        >
          Create another user
        </button>
      </div>
    </div>
  );
}
