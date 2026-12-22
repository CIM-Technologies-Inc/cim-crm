"use client";

import NextLink from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import {
  FormMessage,
  PasswordField,
  SubmitButton,
  TextField,
} from "@/components/forms/form-fields";
import { emailError } from "@/lib/auth/validation";

import { signIn, type LoginState } from "./actions";

export function LoginForm({ next, notice }: { next?: string; notice?: React.ReactNode }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(signIn, {});
  const [clientErrors, setClientErrors] = useState<LoginState["fieldErrors"]>();

  // Check required fields and the email format before submitting (kickoff §7.2).
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    const errors: LoginState["fieldErrors"] = {};
    const badEmail = emailError(String(form.get("email") ?? ""));
    if (badEmail) errors.email = badEmail;
    if (!String(form.get("password") ?? "")) errors.password = "Enter your password.";
    if (errors.email || errors.password) {
      event.preventDefault();
      setClientErrors(errors);
      const first = errors.email ? "email" : "password";
      event.currentTarget.querySelector<HTMLInputElement>(`#${first}`)?.focus();
      return;
    }
    setClientErrors(undefined);
  }

  const fieldErrors = clientErrors ?? state.fieldErrors;

  return (
    <form action={formAction} onSubmit={onSubmit} noValidate className="space-y-4">
      {state.error && !clientErrors ? (
        <FormMessage tone="error">{state.error}</FormMessage>
      ) : (
        notice
      )}
      {next && <input type="hidden" name="next" value={next} />}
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
        error={fieldErrors?.email}
      />
      <PasswordField
        id="password"
        name="password"
        label="Password"
        autoComplete="current-password"
        required
        hideRequiredMark
        error={fieldErrors?.password}
      />
      <SubmitButton pending={pending} pendingText="Signing in…">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm">
        <NextLink
          href="/forgot-password"
          className="font-medium text-brand underline underline-offset-2 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
        >
          Forgot password?
        </NextLink>
      </p>
    </form>
  );
}
