"use server";

// Changes on the user page (kickoff §7.4): display name, role, deactivate and reactivate.
// Each action checks its permission here, and the database function checks it again, plus
// the rules it owns: not your own role or account, the last active Administrator, and the
// user's current status (migrations 6 and 9). Every change writes its own change-history
// entry in the same database transaction. Logs carry the error code only.
import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";

import type { SignedInUser } from "@/lib/auth/server";
import type { PermissionKey } from "@/lib/authorization/permission-keys";
import { PermissionDeniedError, requirePermission } from "@/lib/authorization/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isUserId } from "@/lib/users/detail";
import { DISPLAY_NAME_MAX } from "@/lib/users/validation";

export interface UserActionState {
  /** Shown after the change worked. */
  done?: string;
  /** The change did not happen (or, with warning, only partly). */
  error?: string;
  /** The change happened, but a follow-up step failed. */
  warning?: string;
  fieldError?: string;
}

const LAST_ADMIN =
  "This change would leave no active Administrator. Give another active user the Administrator role first.";
const TRY_AGAIN =
  "Nothing was changed. Please try again. If it keeps happening, tell the system administrator.";

// A ban long enough to mean "until reactivated" (Supabase Auth takes a duration).
const BAN_UNTIL_REACTIVATED = "876000h";

async function actorWith(
  permission: PermissionKey,
): Promise<{ actor: SignedInUser } | { state: UserActionState }> {
  try {
    return { actor: await requirePermission(permission) };
  } catch (e) {
    if (e instanceof PermissionDeniedError) {
      return { state: { error: "Your role is not allowed to make this change." } };
    }
    throw e; // includes the redirect for a session that has ended
  }
}

interface DbError {
  code?: string;
  message?: string;
}

function logFailure(what: string, error: DbError) {
  console.error(`${what} failed:`, error.code);
}

/** Display name (users.update). */
export async function updateDisplayName(
  userId: string,
  _prev: UserActionState,
  formData: FormData,
): Promise<UserActionState> {
  const check = await actorWith("users.update");
  if ("state" in check) return check.state;
  if (!isUserId(userId)) return { error: "This user does not exist." };

  const displayName = String(formData.get("displayName") ?? "").trim();
  if (!displayName) return { fieldError: "Enter a display name." };
  if (displayName.length > DISPLAY_NAME_MAX) {
    return { fieldError: `Use ${DISPLAY_NAME_MAX} characters or fewer.` };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_user_profile", {
    p_user_id: userId,
    p_display_name: displayName,
    p_request_id: randomUUID(),
  });
  if (error) {
    if (error.code === "23514")
      return { fieldError: "Enter a display name of 1 to 100 characters." };
    if (error.code === "P0002") return { error: "This user does not exist." };
    if (error.code === "42501") return { error: "Your role is not allowed to make this change." };
    logFailure("update_user_profile", error);
    return { error: TRY_AGAIN };
  }

  refresh();
  return { done: "Display name saved." };
}

/** Role (roles.assign). */
export async function changeRole(
  userId: string,
  _prev: UserActionState,
  formData: FormData,
): Promise<UserActionState> {
  const check = await actorWith("roles.assign");
  if ("state" in check) return check.state;
  if (!isUserId(userId)) return { error: "This user does not exist." };
  if (userId === check.actor.id) return { error: "You can't change your own role." };

  const roleId = String(formData.get("roleId") ?? "").trim();
  if (!isUserId(roleId)) return { fieldError: "Choose a role from the list." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_user_role", {
    p_user_id: userId,
    p_role_id: roleId,
    p_request_id: randomUUID(),
  });
  if (error) {
    if (error.code === "23514") return { error: LAST_ADMIN };
    if (error.code === "P0002") {
      return { error: "This user is deactivated. Reactivate them before changing their role." };
    }
    if (error.code === "22023") {
      return error.message?.includes("already has")
        ? { fieldError: "The user already has this role. Choose a different one." }
        : { fieldError: "That role is no longer available. Choose another." };
    }
    if (error.code === "42501") {
      return error.message?.includes("own role")
        ? { error: "You can't change your own role." }
        : { error: "Your role is not allowed to make this change." };
    }
    logFailure("assign_user_role", error);
    return { error: TRY_AGAIN };
  }

  refresh();
  return { done: "Role changed." };
}

/**
 * Deactivate (users.deactivate). The database marks the user deactivated first (that is what
 * the app and the access token hook check), then Supabase Auth bans the account so it cannot
 * sign in at all. If the ban fails, the account is still blocked by the deactivated status.
 */
export async function deactivateUser(userId: string): Promise<UserActionState> {
  const check = await actorWith("users.deactivate");
  if ("state" in check) return check.state;
  if (!isUserId(userId)) return { error: "This user does not exist." };
  if (userId === check.actor.id) return { error: "You can't deactivate your own account." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("deactivate_user", {
    p_user_id: userId,
    p_request_id: randomUUID(),
  });
  if (error) {
    if (error.code === "23514") return { error: LAST_ADMIN };
    if (error.code === "P0002") return { error: "This user is already deactivated." };
    if (error.code === "42501") {
      return error.message?.includes("own account")
        ? { error: "You can't deactivate your own account." }
        : { error: "Your role is not allowed to make this change." };
    }
    logFailure("deactivate_user", error);
    return { error: TRY_AGAIN };
  }

  const { error: banError } = await createAdminClient().auth.admin.updateUserById(userId, {
    ban_duration: BAN_UNTIL_REACTIVATED,
  });
  refresh();
  if (banError) {
    console.error("Auth ban failed:", banError.status, banError.code);
    return {
      warning:
        "The user is deactivated and can't use CIM CRM, but the extra sign-in block in Supabase could not be set. Tell the system administrator.",
    };
  }
  return { done: "User deactivated. They can no longer sign in." };
}

/**
 * Reactivate (users.deactivate covers reactivation, OD-18). The Auth ban is lifted first:
 * if the database step then fails, the account stays blocked by its deactivated status, so
 * nothing is left half-open.
 */
export async function reactivateUser(userId: string): Promise<UserActionState> {
  const check = await actorWith("users.deactivate");
  if ("state" in check) return check.state;
  if (!isUserId(userId)) return { error: "This user does not exist." };

  const { error: unbanError } = await createAdminClient().auth.admin.updateUserById(userId, {
    ban_duration: "none",
  });
  if (unbanError) {
    console.error("Auth unban failed:", unbanError.status, unbanError.code);
    return { error: TRY_AGAIN };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reactivate_user", {
    p_user_id: userId,
    p_request_id: randomUUID(),
  });
  if (error) {
    if (error.code === "P0002") return { error: "This user is already active." };
    if (error.code === "42501") return { error: "Your role is not allowed to make this change." };
    logFailure("reactivate_user", error);
    return { error: TRY_AGAIN };
  }

  refresh();
  return { done: "User reactivated. They can sign in again." };
}
