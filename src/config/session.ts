// Session policy (OD-6, OD-23; open-decisions.md section D).
// The idle sign-out lives in this ONE place until it moves to Settings.

/** Sign the user out after this many hours with no request from them. */
export const IDLE_TIMEOUT_HOURS = 8;

/** HttpOnly cookie holding the time (ms since epoch) of the user's last real request. */
export const LAST_ACTIVITY_COOKIE = "moms_last_activity";

/** Long-lived on purpose: a missing activity cookie next to a session counts as expired. */
export const ACTIVITY_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
