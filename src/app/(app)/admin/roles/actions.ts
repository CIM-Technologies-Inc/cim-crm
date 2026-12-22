"use server";

// Changes on the Roles & Permissions page (migration 21, OD-2): add, rename, retire and
// restore roles, set what a role can do, and put back earlier permissions from a role's
// history. Each action checks roles.update here, and the database function checks it again
// with its own rules: nobody changes their own role, someone active can always assign and
// edit roles, a role with users cannot be retired, and a save based on an old version is
// refused. Every change writes a change-history entry in the same transaction. Logs carry
// the error code only.
import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";

import { PermissionDeniedError, requirePermission } from "@/lib/authorization/server";
import { isId } from "@/lib/settings/format";
import { createClient } from "@/lib/supabase/server";

export interface RoleActionState {
  /** Shown after the change worked (or when nothing needed changing). */
  done?: string;
  /** The change did not happen. */
  error?: string;
  nameError?: string;
  descriptionError?: string;
  /** The new role's id, after createRole. */
  roleId?: string;
}

const NOT_ALLOWED = "Your role is not allowed to change roles.";
const OWN_ROLE =
  "You can't change your own role. Another Administrator, on a different role, can make this change.";
const GONE = "This role or history entry no longer exists. Refresh the page.";
const CHANGED =
  "Someone else changed this role while you were editing. Nothing was saved: refresh the page to see the latest, then make your change again.";
const TRY_AGAIN =
  "Nothing was changed. Please try again. If it keeps happening, tell the system administrator.";

async function allowed(): Promise<RoleActionState | null> {
  try {
    await requirePermission("roles.update");
    return null;
  } catch (e) {
    if (e instanceof PermissionDeniedError) return { error: NOT_ALLOWED };
    throw e; // includes the redirect for a session that has ended
  }
}

/** Turns a database error into a message on the right field, or a general one. */
function roleError(fn: string, error: { code: string; message: string }): RoleActionState {
  switch (error.code) {
    // The database's own wording: "There is already a role named …", "Enter a name of 1 to
    // 100 characters", "The description can be up to 300 characters", "Restore this role…".
    case "23505":
    case "22023":
      if (/description/i.test(error.message)) return { descriptionError: `${error.message}.` };
      if (/name/i.test(error.message)) return { nameError: `${error.message}.` };
      return { error: `${error.message}.` };
    // "Move the 2 users on this role to another role first", "This change would leave no
    // active Administrator", "…nobody who can edit roles".
    case "23514":
      return { error: `${error.message}.` };
    case "40001":
      return { error: CHANGED };
    case "P0002":
      return { error: GONE };
    case "42501":
      return { error: /own role/i.test(error.message) ? OWN_ROLE : NOT_ALLOWED };
    default:
      console.error(`${fn} failed:`, error.code);
      return { error: TRY_AGAIN };
  }
}

function roleFields(formData: FormData) {
  return {
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
}

/** Add a role from the form's name, description and optional "copy_from" role. */
export async function createRole(
  _prev: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const refused = await allowed();
  if (refused) return refused;

  const { name, description } = roleFields(formData);
  const copyFrom = String(formData.get("copy_from") ?? "");
  if (copyFrom && !isId(copyFrom)) return { error: GONE };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_role", {
    p_name: name,
    p_description: description,
    p_copy_from: copyFrom || null,
    p_request_id: randomUUID(),
  });
  if (error) return roleError("create_role", error);

  refresh();
  return { done: `Added ${name.trim()}.`, roleId: data as string };
}

/** Rename a role or change its description. */
export async function updateRole(
  roleId: string,
  _prev: RoleActionState,
  formData: FormData,
): Promise<RoleActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(roleId)) return { error: GONE };

  const { name, description } = roleFields(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_role", {
    p_role_id: roleId,
    p_name: name,
    p_description: description,
    p_request_id: randomUUID(),
  });
  if (error) return roleError("update_role", error);

  refresh();
  return { done: data === false ? "No change." : "Saved." };
}

/** Set exactly which permissions a role grants. `version` is the role as the page read it. */
export async function saveRolePermissions(
  roleId: string,
  permissionKeys: string[],
  version: string,
): Promise<RoleActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(roleId)) return { error: GONE };
  if (
    !Array.isArray(permissionKeys) ||
    permissionKeys.length > 200 ||
    !permissionKeys.every((k) => typeof k === "string" && /^[a-z_]+\.[a-z_]+$/.test(k))
  ) {
    return { error: TRY_AGAIN };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_role_permissions", {
    p_role_id: roleId,
    p_permission_keys: permissionKeys,
    p_version: version,
    p_request_id: randomUUID(),
  });
  if (error) return roleError("set_role_permissions", error);

  refresh();
  return { done: data === false ? "No change." : "Permissions saved." };
}

/** Put back the permissions a role had just before an earlier change. */
export async function restoreRolePermissions(historyId: string): Promise<RoleActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(historyId)) return { error: GONE };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("restore_role_permissions", {
    p_history_id: historyId,
    p_request_id: randomUUID(),
  });
  if (error) return roleError("restore_role_permissions", error);

  refresh();
  return {
    done: data === false ? "No change: the role already has those permissions." : "Restored.",
  };
}

/** Retire a role (retire = true) or restore a retired one. */
export async function setRoleRetired(roleId: string, retire: boolean): Promise<RoleActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(roleId)) return { error: GONE };

  const fn = retire ? "retire_role" : "restore_role";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, {
    p_role_id: roleId,
    p_request_id: randomUUID(),
  });
  if (error) return roleError(fn, error);

  refresh();
  if (data === false) return { done: retire ? "Already retired." : "Already active." };
  return { done: retire ? "Retired." : "Restored." };
}
