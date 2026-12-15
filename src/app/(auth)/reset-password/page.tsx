import type { Metadata } from "next";
import NextLink from "next/link";
import { Suspense } from "react";

import { FormMessage } from "@/components/forms/form-fields";
import { NewPasswordForm } from "@/components/forms/new-password-form";
import { isRecoverySession } from "@/lib/auth/recovery";
import { createClient } from "@/lib/supabase/server";

import { resetPassword } from "./actions";

export const metadata: Metadata = { title: "Set new password | MOMS" };

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">Set new password</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Checking your link…</p>}>
        <ResetPasswordContent />
      </Suspense>
    </>
  );
}

// Only a session opened from a reset link may set a new password here.
async function ResetPasswordContent() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims?.sub || !isRecoverySession(data.claims)) {
    return (
      <div className="mt-6 space-y-4">
        <FormMessage tone="error">
          This reset link has expired or has already been used.
        </FormMessage>
        <p className="text-center text-sm">
          <NextLink
            href="/forgot-password"
            className="font-medium text-brand-primary underline underline-offset-2 hover:text-brand-accent focus-visible:outline-2 focus-visible:outline-brand-accent"
          >
            Request a new link
          </NextLink>
        </p>
      </div>
    );
  }

  return (
    <div className="mt-6">
      <NewPasswordForm action={resetPassword} submitLabel="Save new password" />
    </div>
  );
}
