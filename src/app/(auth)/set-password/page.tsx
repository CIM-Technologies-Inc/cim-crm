import type { Metadata } from "next";

import { FormMessage } from "@/components/forms/form-fields";
import { NewPasswordForm } from "@/components/forms/new-password-form";
import { signOut } from "@/lib/auth/actions";

import { setOwnPassword } from "./actions";

export const metadata: Metadata = { title: "Set your password | MOMS" };

// Shown after the first sign-in with a temporary password, and the only page open until the
// password is changed (the proxy, the Server Function and the database all enforce this).
export default function SetPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">Set your password</h1>
      <div className="mt-4 mb-6">
        <FormMessage tone="notice">Please set your own password to continue.</FormMessage>
      </div>
      <NewPasswordForm action={setOwnPassword} submitLabel="Save password" />
      <form action={signOut} className="mt-6 text-center">
        <button
          type="submit"
          className="text-sm font-medium text-brand-primary underline underline-offset-2 hover:text-brand-accent focus-visible:outline-2 focus-visible:outline-brand-accent"
        >
          Sign out
        </button>
      </form>
    </>
  );
}
