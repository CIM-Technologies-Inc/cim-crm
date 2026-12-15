"use server";

import { redirect } from "next/navigation";

import type { NewPasswordFormState } from "@/components/forms/new-password-form";
import { loginUrl } from "@/lib/auth/paths";
import { passwordUpdateMessage } from "@/lib/auth/password-errors";
import { isRecoverySession } from "@/lib/auth/recovery";
import { clearActivity } from "@/lib/auth/server";
import { newPasswordErrors } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

// "Set new password" from a reset link (kickoff §7.3). Saving the password clears
// must_change_password and records the change in the database (ERD D8).
export async function resetPassword(
  _prev: NewPasswordFormState,
  formData: FormData,
): Promise<NewPasswordFormState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub || !isRecoverySession(data.claims)) {
    redirect("/forgot-password?link=expired");
  }

  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const fieldErrors = newPasswordErrors(password, confirm);
  if (fieldErrors.password || fieldErrors.confirm) return { fieldErrors };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: passwordUpdateMessage(error) };

  const { error: auditError } = await supabase.rpc("log_audit_event", {
    p_action: "auth.password_reset_completed",
  });
  if (auditError) console.error("Audit auth.password_reset_completed failed:", auditError.code);

  // Sign out everywhere, including this reset session, then sign in with the new password.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
  if (signOutError) console.error("Global sign-out failed:", signOutError.code);
  await clearActivity();
  redirect(loginUrl("password_reset"));
}
