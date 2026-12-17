// Next.js proxy (called middleware before Next.js 16). Runs before every page request.
// It does quick checks and redirects only. It is NOT the only control: the database (RLS,
// current_user_can_act(), the access token hook) and the server-side checks in the (app)
// layout and Server Functions enforce the same rules (ERD D9, D16; kickoff §7.1).
//
// 1. Refresh the Supabase session cookies.
// 2. Idle sign-out after the Idle sign-out setting's hours with no request from the user
//    (OD-6, note A; Settings & Lists). DEFAULT_IDLE_TIMEOUT_HOURS if it can't be read.
// 3. End the session of a deactivated account, an expired temporary password, a session that
//    started before an administrator reset the password, or one Supabase Auth has deleted.
// 4. Keep a user with a temporary password on "Set your password".
// 5. Send signed-out visitors to the login page, remembering the page they asked for.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import {
  ACTIVITY_COOKIE_MAX_AGE_SECONDS,
  DEFAULT_IDLE_TIMEOUT_HOURS,
  LAST_ACTIVITY_COOKIE,
} from "@/config/session";
import {
  HOME_PAGE,
  OPEN_ROUTES,
  SET_PASSWORD_PAGE,
  SIGNED_OUT_PAGES,
  loginUrl,
  type LoginReason,
} from "@/lib/auth/paths";
import { isRecoverySession } from "@/lib/auth/recovery";
import type { AccountState } from "@/lib/auth/server";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";

const HOUR_MS = 60 * 60 * 1000;

/** The idle limit from the setting, or the default if the value is missing or not usable. */
function idleLimitMs(hours: number | null | undefined): number {
  const h = typeof hours === "number" && Number.isInteger(hours) && hours > 0 ? hours : null;
  return (h ?? DEFAULT_IDLE_TIMEOUT_HOURS) * HOUR_MS;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // The reset-link handler sets up its own session.
  if (path === "/auth/confirm") return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Verifies the access token (refreshing it when needed). Never trust getSession() here.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  const redirect = (target: string) => {
    const r = NextResponse.redirect(new URL(target, request.url));
    for (const cookie of response.cookies.getAll()) r.cookies.set(cookie);
    return r;
  };

  const endSession = async (reason: LoginReason) => {
    if (reason === "session_expired") {
      await supabase.rpc("log_audit_event", { p_action: "auth.session_expired" });
    }
    await supabase.auth.signOut({ scope: "local" });
    response.cookies.delete(LAST_ACTIVITY_COOKIE);
    return redirect(loginUrl(reason));
  };

  const isSignedOutPage = (SIGNED_OUT_PAGES as readonly string[]).includes(path);
  const isOpenRoute = (OPEN_ROUTES as readonly string[]).includes(path);

  // Signed out.
  if (!userId) {
    if (isSignedOutPage || isOpenRoute) return response;
    const next = path === "/" ? undefined : `${path}${request.nextUrl.search}`;
    return redirect(loginUrl(undefined, next));
  }

  // Signed in from a reset link: that session can only set a new password (or sign out).
  // The reset page checks the rest itself.
  if (isRecoverySession(data?.claims)) {
    return path === "/reset-password" ? response : redirect("/reset-password");
  }

  // Idle sign-out, part 1. A missing activity cookie next to a session counts as expired.
  const last = Number(request.cookies.get(LAST_ACTIVITY_COOKIE)?.value);
  if (!Number.isFinite(last) || last <= 0) return endSession("session_expired");

  // Account state: works for a user who still has a temporary password. It also carries the
  // Idle sign-out setting, so the setting costs no extra database call.
  const { data: state, error } = await supabase.rpc("my_account_state").maybeSingle<AccountState>();
  if (error || !state) return endSession("error");
  // Idle sign-out, part 2: compared with the setting.
  if (Date.now() - last > idleLimitMs(state.idle_timeout_hours)) {
    return endSession("session_expired");
  }
  if (state.status !== "active") return endSession("deactivated");
  // An administrator reset the password after this session started (migrations 15, 18).
  if (state.session_superseded) return endSession("password_reset_by_admin");
  // Supabase Auth has deleted this session (for example "sign out other browsers").
  if (state.session_ended) return endSession("session_ended");
  if (state.must_change_password && state.temp_password_expired) {
    return endSession("temporary_password_expired");
  }

  if (state.must_change_password) {
    if (path !== SET_PASSWORD_PAGE) return redirect(SET_PASSWORD_PAGE);
  } else if (path === SET_PASSWORD_PAGE || isSignedOutPage || isOpenRoute) {
    return redirect(HOME_PAGE);
  }

  // Record activity for real requests only (not link prefetches).
  if (!request.headers.has("next-router-prefetch")) {
    response.cookies.set(LAST_ACTIVITY_COOKIE, String(Date.now()), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS,
    });
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
