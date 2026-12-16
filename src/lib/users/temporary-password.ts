// Generates a temporary password for a new account (kickoff §7.1, OD-11 interim choice):
// 16 random characters from a set without look-alikes (0/O, 1/l/I), with at least one of
// each kind. Same rules as supabase/seed/bootstrap-admin.mjs.
// The result is shown to the Administrator once and is never stored, logged or emailed.
import "server-only";

import { randomInt } from "node:crypto";

const SETS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*-_=+?"];

export const TEMPORARY_PASSWORD_LENGTH = 16;

export function generateTemporaryPassword(length = TEMPORARY_PASSWORD_LENGTH): string {
  const all = SETS.join("");
  const chars = SETS.map((s) => s[randomInt(s.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
