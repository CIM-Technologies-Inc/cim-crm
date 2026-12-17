import type { Metadata } from "next";
import { Suspense } from "react";

import { FormMessage } from "@/components/forms/form-fields";
import type { LoginReason } from "@/lib/auth/paths";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

// Why the user arrived here (set by the proxy and the sign-out/reset flows).
const REASONS: Record<LoginReason, { tone: "error" | "notice" | "success"; text: string }> = {
  session_expired: { tone: "notice", text: "Your session has ended. Please sign in again." },
  session_ended: { tone: "notice", text: "Your session has ended. Please sign in again." },
  signed_out: { tone: "success", text: "You have signed out." },
  deactivated: {
    tone: "error",
    text: "This account cannot sign in. Please contact the Administrator.",
  },
  temporary_password_expired: {
    tone: "error",
    text: "Your temporary password has expired. Please contact the Administrator.",
  },
  password_reset: {
    tone: "success",
    text: "Your password has been changed. Please sign in with your new password.",
  },
  password_reset_by_admin: {
    tone: "notice",
    text: "An administrator reset your password. Sign in with the temporary password they gave you.",
  },
  error: { tone: "error", text: "Something went wrong. Please try again." },
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="font-heading text-2xl font-semibold text-ink">Sign in</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        Accounts are created by the Administrator. There is no sign-up.
      </p>
      <Suspense fallback={<LoginForm />}>
        <LoginWithParams searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function LoginWithParams({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const reason = typeof params.reason === "string" ? params.reason : undefined;
  const next = typeof params.next === "string" ? params.next : undefined;
  const message = reason && reason in REASONS ? REASONS[reason as LoginReason] : undefined;
  return (
    <LoginForm
      next={next}
      notice={message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
    />
  );
}
