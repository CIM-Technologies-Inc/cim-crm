// Session policy (OD-6, OD-23; open-decisions.md section D).
// The idle sign-out is the "Idle sign-out" setting (Settings & Lists, migration 19). The
// proxy reads it on every request; this default is used only if it cannot be read.

/** Sign the user out after this many hours with no request, if the setting can't be read. */
export const DEFAULT_IDLE_TIMEOUT_HOURS = 8;

/** HttpOnly cookie holding the time (ms since epoch) of the user's last real request. */
export const LAST_ACTIVITY_COOKIE = "crm_last_activity";

/** Long-lived on purpose: a missing activity cookie next to a session counts as expired. */
export const ACTIVITY_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
