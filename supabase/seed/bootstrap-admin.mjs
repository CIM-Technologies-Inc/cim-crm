// Creates the FIRST Administrator in a Supabase project. Run once per environment:
//   pnpm bootstrap:admin
// It asks for the email and display name in the terminal, generates a temporary password,
// creates the account through the Auth Admin API and shows the password ONCE.
// The password is never stored, logged or emailed (kickoff §7.1).
// The database accepts this only while there are no profiles at all, and only for a role
// that can assign roles (migrations 8 and 11). The user must change the password at first
// sign-in, within 24 hours (OD-12).
import { randomInt, randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !secretKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY (see .env.example).");
  process.exit(1);
}

// 16 characters from a set without look-alikes (0/O, 1/l/I), with at least one of each kind
// (OD-11 interim choice).
function generateTemporaryPassword(length = 16) {
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%^&*-_=+?",
  ];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const projectRef = new URL(url).hostname.split(".")[0];
const rl = createInterface({ input: stdin, output: stdout });

console.log(`\nCreate the first Administrator in Supabase project: ${projectRef}\n`);
const email = (await rl.question("Email: ")).trim().toLowerCase();
const displayName = (await rl.question("Display name: ")).trim();
if (
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  displayName.length < 1 ||
  displayName.length > 100
) {
  console.error("Please enter a valid email and a display name of 1 to 100 characters.");
  process.exit(1);
}
const answer = (
  await rl.question(`Create ${email} as the first Administrator in ${projectRef}? Type yes: `)
).trim();
rl.close();
if (answer !== "yes") {
  console.log("Cancelled. Nothing was created.");
  process.exit(0);
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const temporaryPassword = generateTemporaryPassword();
const { data, error } = await supabase.auth.admin.createUser({
  email,
  password: temporaryPassword,
  email_confirm: true,
  app_metadata: {
    moms_provisioning: {
      display_name: displayName,
      role_key: "administrator", // the database checks this role can assign roles
      request_id: `bootstrap-${randomUUID()}`,
    },
  },
});

if (error) {
  console.error(`\nNot created: ${error.message}`);
  console.error(
    "If an Administrator already exists, this script cannot run again: use Forgot password, or ask an Administrator.",
  );
  process.exit(1);
}

console.log(`\nCreated: ${data.user.email}`);
console.log("\nTemporary password (shown once; it is not saved anywhere):\n");
console.log(`    ${temporaryPassword}\n`);
console.log("Sign in within 24 hours and set your own password. After that it expires;");
console.log("then use Forgot password.\n");
