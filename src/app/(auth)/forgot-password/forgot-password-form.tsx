"use client";

import NextLink from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import { FormMessage, SubmitButton, TextField } from "@/components/forms/form-fields";
import { emailError } from "@/lib/auth/validation";

import { requestPasswordReset, type ForgotPasswordState } from "./actions";

export function ForgotPasswordForm({ notice }: { notice?: React.ReactNode }) {
  const [state, formAction, pending] = useActionState<ForgotPasswordState, FormData>(
    requestPasswordReset,
    {},
  );
  const [clientError, setClientError] = useState<string>();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const error = emailError(String(new FormData(event.currentTarget).get("email") ?? ""));
    if (error) {
      event.preventDefault();
      setClientError(error);
      event.currentTarget.querySelector<HTMLInputElement>("#email")?.focus();
      return;
    }
    setClientError(undefined);
  }

  const backLink = (
    <p className="text-center text-sm">
      <NextLink
        href="/login"
        className="font-medium text-brand underline underline-offset-2 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
      >
        Back to sign in
      </NextLink>
    </p>
  );

  if (state.sent) {
    return (
      <div className="space-y-4">
        <FormMessage tone="success">
          If this email belongs to an account, a reset link has been sent. The link works for 1
          hour. Check your inbox and spam folder.
        </FormMessage>
        {backLink}
      </div>
    );
  }

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="space-y-4">
      {notice}
      <TextField
        id="email"
        name="email"
        label="Email address"
        type="email"
        autoComplete="username"
        inputMode="email"
        required
        hideRequiredMark
        defaultValue={state.email}
        error={clientError ?? state.fieldErrors?.email}
      />
      <SubmitButton pending={pending} pendingText="Sending…">
        Send reset link
      </SubmitButton>
      {backLink}
    </form>
  );
}
