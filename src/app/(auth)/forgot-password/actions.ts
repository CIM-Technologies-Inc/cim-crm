"use server";

import { headers } from "next/headers";

import { emailError } from "@/lib/auth/validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export interface ForgotPasswordState {
  sent?: boolean;
  fieldErrors?: { email?: string };
  email?: string;
}

// Always the same answer, so the page never reveals whether an email has an account
// (kickoff §7.3). Only active accounts get an email; problems are logged on the server only.
export async function requestPasswordReset(
  _prev: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const email = String(formData.get("email") ?? "").trim();
  const badEmail = emailError(email);
  if (badEmail) return { fieldErrors: { email: badEmail }, email };

  const { data: allowed, error: checkError } = await createAdminClient().rpc(
    "password_reset_allowed",
    { p_email: email },
  );
  if (checkError) console.error("password_reset_allowed failed:", checkError.code);

  if (allowed === true) {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    // The server client keeps the PKCE verifier in a cookie for /auth/confirm.
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${proto}://${host}/auth/confirm`,
    });
    if (error) console.error("Password reset email failed:", error.status, error.code);
  }

  return { sent: true };
}
