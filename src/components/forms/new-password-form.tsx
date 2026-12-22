"use client";

// New password + confirmation, with the rules shown before the user types (kickoff §7.3).
// Used by "Set your password" (first sign-in) and "Set new password" (reset link).
import { useActionState, useState, type FormEvent } from "react";

import { PASSWORD_RULES } from "@/config/password-rules";
import { newPasswordErrors } from "@/lib/auth/validation";

import { FormMessage, PasswordField, PasswordRules, SubmitButton } from "./form-fields";

export interface NewPasswordFormState {
  error?: string;
  fieldErrors?: { password?: string; confirm?: string };
}

export function NewPasswordForm({
  action,
  submitLabel,
}: {
  action: (state: NewPasswordFormState, formData: FormData) => Promise<NewPasswordFormState>;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [clientErrors, setClientErrors] = useState<NewPasswordFormState["fieldErrors"]>();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    const errors = newPasswordErrors(
      String(form.get("password") ?? ""),
      String(form.get("confirm") ?? ""),
    );
    if (errors.password || errors.confirm) {
      event.preventDefault();
      setClientErrors(errors);
      const first = errors.password ? "password" : "confirm";
      event.currentTarget.querySelector<HTMLInputElement>(`#${first}`)?.focus();
      return;
    }
    setClientErrors(undefined);
  }

  const fieldErrors = clientErrors ?? state.fieldErrors;

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="space-y-4">
      {state.error && !clientErrors && <FormMessage tone="error">{state.error}</FormMessage>}
      <PasswordRules id="password-rules" rules={PASSWORD_RULES} />
      <PasswordField
        id="password"
        name="password"
        label="New password"
        autoComplete="new-password"
        required
        hideRequiredMark
        aria-describedby="password-rules"
        error={fieldErrors?.password}
      />
      <PasswordField
        id="confirm"
        name="confirm"
        label="Confirm new password"
        autoComplete="new-password"
        required
        hideRequiredMark
        error={fieldErrors?.confirm}
      />
      <SubmitButton pending={pending} pendingText="Saving…">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
