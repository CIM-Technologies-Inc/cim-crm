// Supabase client for Server Components, Server Functions and Route Handlers.
// Acts as the signed-in user (publishable key + session cookies), so Row Level Security applies.
// Create a new client for every request; never share one across requests.
import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";

import { supabasePublishableKey, supabaseUrl } from "./env";

export async function createClient() {
  const cookieStore = await cookies();
  // Supabase checks the session's expiry time (Date.now()) as it starts. io() tells
  // Next.js (Cache Components) that this runs per request, never in a prerender.
  await io();

  return createServerClient(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. Session refresh is written by the
          // proxy (src/proxy.ts, Slice C) and by Server Functions, which can set cookies.
        }
      },
    },
  });
}
