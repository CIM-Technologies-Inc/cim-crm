import type { Metadata } from "next";
import { Suspense } from "react";

import { FormMessage } from "@/components/forms/form-fields";

import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  return (
    <>
      <h1 className="font-heading text-2xl font-semibold text-ink">Forgot password</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        Enter the email address of your account. We will send you a link to set a new password.
      </p>
      <Suspense fallback={<ForgotPasswordForm />}>
        <FormWithNotice searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function FormWithNotice({
  searchParams,
}: Pick<PageProps<"/forgot-password">, "searchParams">) {
  const { link } = await searchParams;
  return (
    <ForgotPasswordForm
      notice={
        link === "expired" && (
          <FormMessage tone="error">
            This reset link has expired or has already been used. Request a new link below.
          </FormMessage>
        )
      }
    />
  );
}
