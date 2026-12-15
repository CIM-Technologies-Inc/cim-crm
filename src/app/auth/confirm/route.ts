// Where the password-reset email link lands (kickoff §7.3). Supabase Auth's supported flows:
//   * ?code=...                       PKCE (default template, same browser that asked)
//   * ?token_hash=...&type=recovery   email template that links here directly (any browser)
// Success opens "Set new password"; an expired or used link goes back to Forgot password.
import { NextResponse, type NextRequest } from "next/server";

import { markActivity } from "@/lib/auth/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const supabase = await createClient();
  let ok = false;

  if (tokenHash && type === "recovery") {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    if (error) console.error("Reset link verify failed:", error.status, error.code);
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) console.error("Reset link exchange failed:", error.status, error.code);
    ok = !error;
  }

  if (!ok) {
    return NextResponse.redirect(new URL("/forgot-password?link=expired", request.url));
  }
  await markActivity();
  return NextResponse.redirect(new URL("/reset-password", request.url));
}
