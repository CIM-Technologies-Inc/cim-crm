"use server";

import { redirect } from "next/navigation";

import { SET_PASSWORD_PAGE, safeNextPath } from "@/lib/auth/paths";
import { getAccountState, markActivity } from "@/lib/auth/server";
import { emailError } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

export interface LoginState {
  error?: string;
  fieldErrors?: { email?: string; password?: string };
  email?: string;
}

// Plain-language messages (kickoff §7.2). Never say which of email or password was wrong.
const MESSAGES = {
  wrong: "Email or password is incorrect.",
  tooMany: "Too many attempts. Please wait a few minutes and try again.",
  deactivated: "This account cannot sign in. Please contact the Administrator.",
  expired: "Your temporary password has expired. Please contact the Administrator.",
  failed: "Something went wrong. Please try again.",
} as const;

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = formData.get("next");

  const fieldErrors: LoginState["fieldErrors"] = {};
  const badEmail = emailError(email);
  if (badEmail) fieldErrors.email = badEmail;
  if (!password) fieldErrors.password = "Enter your password.";
  if (fieldErrors.email || fieldErrors.password) return { fieldErrors, email };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // The access token hook (ERD D16) refuses with these messages.
    const text = `${error.code ?? ""} ${error.message ?? ""}`;
    if (error.code === "invalid_credentials" || text.includes("account_not_provisioned")) {
      return { error: MESSAGES.wrong, email };
    }
    if (error.status === 429 || error.code === "over_request_rate_limit") {
      return { error: MESSAGES.tooMany, email };
    }
    if (error.code === "user_banned" || text.includes("account_deactivated")) {
      return { error: MESSAGES.deactivated, email };
    }
    if (text.includes("temporary_password_expired")) {
      return { error: MESSAGES.expired, email };
    }
    // Details stay on the server; no email address is logged.
    console.error("Sign-in failed:", error.status, error.code ?? error.name);
    return { error: MESSAGES.failed, email };
  }

  const { error: auditError } = await supabase.rpc("log_audit_event", {
    p_action: "auth.signed_in",
  });
  if (auditError) console.error("Audit auth.signed_in failed:", auditError.code);
  await markActivity();

  const state = await getAccountState(supabase);
  if (state?.must_change_password) redirect(`${SET_PASSWORD_PAGE}?first=1`);
  redirect(safeNextPath(next));
}
