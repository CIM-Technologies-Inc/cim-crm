// A session opened from a password-reset link. Supabase Auth records how a session was
// started in the access token's `amr` claim ("authentication methods references"); a reset
// link gives the method "recovery", and it stays for the whole session, also after refresh.
// Such a session may only set a new password (kickoff §7.3), then it is signed out.

type AmrEntry = { method?: unknown };

export function isRecoverySession(claims: { amr?: unknown } | null | undefined): boolean {
  const amr = claims?.amr;
  return Array.isArray(amr) && amr.some((entry: AmrEntry) => entry?.method === "recovery");
}
