"use server";

// Sign-out, available from every signed-in page including "Set your password".
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import { loginUrl } from "./paths";
import { clearActivity } from "./server";

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) {
    const { error } = await supabase.rpc("log_audit_event", { p_action: "auth.signed_out" });
    if (error) console.error("Audit auth.signed_out failed:", error.code);
    await supabase.auth.signOut({ scope: "local" });
  }
  await clearActivity();
  redirect(loginUrl("signed_out"));
}
