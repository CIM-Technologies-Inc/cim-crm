"use server";

// Create user (kickoff §7.1, §7.4). The server checks users.create, generates the temporary
// password and creates the account with the Auth Admin API. The database trigger checks
// users.create again for the actor, checks the role, creates the profile and role, and
// writes the "user created" audit row, all in the same transaction (migrations 8-12).
// The temporary password is returned once in this response: never stored, logged or emailed.
import { randomUUID } from "node:crypto";

import { PermissionDeniedError, requirePermission } from "@/lib/authorization/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { generateTemporaryPassword } from "@/lib/users/temporary-password";
import { newUserErrors, readNewUser, type NewUserFieldErrors } from "@/lib/users/validation";

export interface CreateUserState {
  values?: { email: string; displayName: string; roleId: string; position: string };
  fieldErrors?: NewUserFieldErrors;
  error?: string;
  created?: { email: string; displayName: string; roleName: string; temporaryPassword: string };
}

const NOT_CREATED = "The user could not be created. Nothing was saved. Please try again.";

export async function createUser(
  _prev: CreateUserState,
  formData: FormData,
): Promise<CreateUserState> {
  let actorId: string;
  try {
    actorId = (await requirePermission("users.create")).id;
  } catch (e) {
    if (e instanceof PermissionDeniedError)
      return { error: "You are not allowed to create users." };
    throw e; // includes the redirect for a session that has ended
  }

  const values = readNewUser(formData);
  const fieldErrors = newUserErrors(values);
  if (Object.keys(fieldErrors).length) return { values, fieldErrors };

  // The role must be one the actor can see and that is active (the trigger checks again).
  const supabase = await createClient();
  const { data: role } = await supabase
    .from("roles")
    .select("name")
    .eq("id", values.roleId)
    .eq("is_active", true)
    .maybeSingle<{ name: string }>();
  if (!role) return { values, fieldErrors: { roleId: "Choose a role from the list." } };

  const temporaryPassword = generateTemporaryPassword();
  const { error } = await createAdminClient().auth.admin.createUser({
    email: values.email,
    password: temporaryPassword,
    email_confirm: true,
    app_metadata: {
      crm_provisioning: {
        actor_id: actorId,
        display_name: values.displayName,
        role_id: values.roleId,
        // Empty: the position follows the role (migration 27).
        ...(values.position ? { position: values.position } : {}),
        request_id: randomUUID(),
      },
    },
  });

  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists") {
      return {
        values,
        fieldErrors: { email: "An account with this email already exists." },
      };
    }
    // Status and code only: never the request, which holds the password.
    console.error("Create user failed:", error.status, error.code);
    return { values, error: NOT_CREATED };
  }

  return {
    created: {
      email: values.email,
      displayName: values.displayName,
      roleName: role.name,
      temporaryPassword,
    },
  };
}
