// Server-side session checks (the Data Access Layer for the signed-in user).
// Pages and Server Functions call these; the proxy's checks are only the first line.
import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACTIVITY_COOKIE_MAX_AGE_SECONDS, LAST_ACTIVITY_COOKIE } from "@/config/session";
import { createClient } from "@/lib/supabase/server";

import { SET_PASSWORD_PAGE, loginUrl } from "./paths";
import { isRecoverySession } from "./recovery";

export interface AccountState {
  status: string;
  must_change_password: boolean;
  temp_password_expired: boolean;
  /** This session or token is older than the current temporary password (migration 18). */
  session_superseded: boolean;
  /** Supabase Auth no longer has this session (migration 18). */
  session_ended: boolean;
  /** The Idle sign-out setting, in hours (migration 19). */
  idle_timeout_hours: number | null;
}

export interface SignedInUser {
  id: string;
  displayName: string;
  /** The name of the user's current role, or null if they have none. */
  roleName: string | null;
  /** Their position (job title, migration 27): the typed one, or the role's name. */
  position: string | null;
  permissions: string[];
}

/** Start the idle clock. Call right after a successful sign-in. */
export async function markActivity(): Promise<void> {
  (await cookies()).set(LAST_ACTIVITY_COOKIE, String(Date.now()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS,
  });
}

export async function clearActivity(): Promise<void> {
  (await cookies()).delete(LAST_ACTIVITY_COOKIE);
}

export async function getAccountState(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<AccountState | null> {
  const { data, error } = await supabase.rpc("my_account_state").maybeSingle<AccountState>();
  if (error) {
    console.error("my_account_state failed:", error.code);
    return null;
  }
  return data;
}

/**
 * The signed-in user who may use the application: active, own password set, not in a
 * password-reset session. Anyone else is redirected (the proxy normally does this first).
 */
export async function requireActiveUser(): Promise<SignedInUser> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect(loginUrl());
  if (isRecoverySession(data?.claims)) redirect("/reset-password");

  const state = await getAccountState(supabase);
  if (!state) redirect(loginUrl("error"));
  if (state.status !== "active") redirect(loginUrl("deactivated"));
  if (state.must_change_password) redirect(SET_PASSWORD_PAGE);

  // Everyone may read their own current role and its name (RLS, migration 7).
  const [{ data: profile }, { data: permissions }, { data: role }] = await Promise.all([
    supabase.from("profiles").select("display_name, position").eq("id", userId).maybeSingle(),
    supabase.rpc("my_permissions"),
    supabase
      .from("user_roles")
      .select("roles(name)")
      .eq("user_id", userId)
      .is("revoked_at", null)
      .maybeSingle<{ roles: { name: string } | null }>(),
  ]);

  return {
    id: userId,
    displayName: (profile?.display_name as string | undefined) ?? "",
    roleName: role?.roles?.name ?? null,
    position: (profile?.position as string | null | undefined) ?? role?.roles?.name ?? null,
    permissions: ((permissions as string[] | null) ?? []).slice(),
  };
}
