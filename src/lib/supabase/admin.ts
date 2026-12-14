// Privileged Supabase client. SERVER ONLY.
// Uses the secret key, which bypasses Row Level Security. Per the data dictionary (§9) it is
// used ONLY for Auth Admin API calls: create user, set a temporary password, ban/unban, and
// reading last sign-in. Never use it for ordinary table reads or writes, and never import it
// from browser code: the "server-only" import makes such an import fail the build.
import "server-only";

import { createClient } from "@supabase/supabase-js";

import { supabaseUrl } from "./env";

export function createAdminClient() {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) {
    throw new Error("Missing environment variable SUPABASE_SECRET_KEY. See .env.example.");
  }

  return createClient(supabaseUrl, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
