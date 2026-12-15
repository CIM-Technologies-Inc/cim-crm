"use server";

import { redirect } from "next/navigation";

import { HOME_PAGE, loginUrl } from "@/lib/auth/paths";
import { passwordUpdateMessage } from "@/lib/auth/password-errors";
import { isRecoverySession } from "@/lib/auth/recovery";
import { getAccountState } from "@/lib/auth/server";
import { newPasswordErrors } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

export interface NewPasswordState {
  error?: string;
  fieldErrors?: { password?: string; confirm?: string };
}

// Forced change of a temporary password (kickoff §7.1). The database trigger clears
// must_change_password and records the change when Supabase Auth saves it (ERD D8).
export async function setOwnPassword(
  _prev: NewPasswordState,
  formData: FormData,
): Promise<NewPasswordState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect(loginUrl());
  if (isRecoverySession(data.claims)) redirect("/reset-password");

  const state = await getAccountState(supabase);
  if (!state || state.status !== "active") redirect(loginUrl("error"));
  if (!state.must_change_password) redirect(HOME_PAGE);
  if (state.temp_password_expired) redirect(loginUrl("temporary_password_expired"));

  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const fieldErrors = newPasswordErrors(password, confirm);
  if (fieldErrors.password || fieldErrors.confirm) return { fieldErrors };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: passwordUpdateMessage(error) };

  // Sign out other sessions (kickoff §7.1); this one continues.
  const { error: othersError } = await supabase.auth.signOut({ scope: "others" });
  if (othersError) console.error("Sign-out of other sessions failed:", othersError.code);

  redirect(HOME_PAGE);
}
