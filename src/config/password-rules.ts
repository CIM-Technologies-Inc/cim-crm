// Password rules shown to users before they type (kickoff §7.3).
// These MIRROR the Supabase Auth settings of the test project, read with
// `supabase config diff` on 2026-12-14: minimum length 6, no character requirements.
// Supabase Auth is what enforces them. OD-11 (interim): Supabase's settings, documented but
// not treated as approved. If the Supabase settings change, change this file to match.

export const PASSWORD_MIN_LENGTH = 6;

export const PASSWORD_RULES: readonly string[] = [
  `At least ${PASSWORD_MIN_LENGTH} characters.`,
  "Different from your current or temporary password.",
];
