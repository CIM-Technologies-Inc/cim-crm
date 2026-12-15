// Plain-language messages for Supabase's refusal of a new password.
import "server-only";

export function passwordUpdateMessage(error: { code?: string; status?: number }): string {
  if (error.code === "same_password") {
    return "Choose a password that is different from your current or temporary password.";
  }
  if (error.code === "weak_password") {
    return "This password does not meet the rules shown above. Please choose another.";
  }
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  // Details stay on the server.
  console.error("Password update failed:", error.status, error.code);
  return "Something went wrong. Please try again.";
}
