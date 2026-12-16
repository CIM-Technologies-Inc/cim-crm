// Server-side permission checks (kickoff §6.1, §9). Pages and Server Functions call these;
// hiding a menu item is only convenience. The database re-checks the same permission keys
// in its policies and functions, so this is never the only control.
// Check permission keys only, never role keys or names (permission matrix).
import "server-only";

import { cache } from "react";

import { requireActiveUser, type SignedInUser } from "@/lib/auth/server";

import type { PermissionKey } from "./permission-keys";

/**
 * The signed-in user, loaded once per request and shared by the layout and the page.
 * Redirects signed-out, temporary-password and reset-link sessions (see requireActiveUser).
 */
export const getCurrentUser: () => Promise<SignedInUser> = cache(requireActiveUser);

/** Whether the signed-in user holds this permission. */
export async function can(permission: PermissionKey): Promise<boolean> {
  const user = await getCurrentUser();
  return user.permissions.includes(permission);
}

export class PermissionDeniedError extends Error {
  constructor(readonly permission: PermissionKey) {
    super(`Missing permission: ${permission}`);
    this.name = "PermissionDeniedError";
  }
}

/**
 * For Server Functions: stops the action unless the user holds the permission.
 * Pages show <NoAccess /> instead (see can()).
 */
export async function requirePermission(permission: PermissionKey): Promise<SignedInUser> {
  const user = await getCurrentUser();
  if (!user.permissions.includes(permission)) throw new PermissionDeniedError(permission);
  return user;
}
