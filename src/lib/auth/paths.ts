// Route lists shared by the proxy and the sign-in pages.

/** Pages for signed-out visitors. A signed-in user who opens one is sent to Home. */
export const SIGNED_OUT_PAGES = ["/login", "/forgot-password"] as const;

/** Routes anyone may open (the reset-link handler and the page it leads to). */
export const OPEN_ROUTES = ["/auth/confirm", "/reset-password"] as const;

/** The only page (besides sign-out) open to a user who still has a temporary password. */
export const SET_PASSWORD_PAGE = "/set-password";

export const HOME_PAGE = "/home";
export const LOGIN_PAGE = "/login";

/** Why the user was sent to the login page. Each maps to one message on that page. */
export type LoginReason =
  | "session_expired"
  | "session_ended"
  | "signed_out"
  | "deactivated"
  | "temporary_password_expired"
  | "password_reset"
  | "password_reset_by_admin"
  | "error";

export function loginUrl(reason?: LoginReason, next?: string): string {
  const params = new URLSearchParams();
  if (reason) params.set("reason", reason);
  if (next) params.set("next", next);
  const query = params.toString();
  return query ? `${LOGIN_PAGE}?${query}` : LOGIN_PAGE;
}

/**
 * The page to open after sign-in. Only same-site paths are accepted ("/x", never "//x" or a
 * full URL), so the link cannot send the user to another website.
 */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) {
    return HOME_PAGE;
  }
  if (next.includes("\\") || /[\u0000-\u001f]/.test(next)) return HOME_PAGE;
  const path = next.split("?")[0];
  if (
    (SIGNED_OUT_PAGES as readonly string[]).includes(path) ||
    (OPEN_ROUTES as readonly string[]).includes(path) ||
    path === SET_PASSWORD_PAGE
  ) {
    return HOME_PAGE;
  }
  return next;
}
