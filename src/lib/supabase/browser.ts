// Supabase client for Client Components (runs in the browser).
// Uses only the publishable key; every query is limited by Row Level Security.
import { createBrowserClient } from "@supabase/ssr";

import { supabasePublishableKey, supabaseUrl } from "./env";

export function createClient() {
  return createBrowserClient(supabaseUrl, supabasePublishableKey);
}
