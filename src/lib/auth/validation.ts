// Field checks used by the forms (before submitting) and again by the Server Functions.
import { PASSWORD_MIN_LENGTH } from "@/config/password-rules";

// Practical email check: something@something.tld, no spaces. Supabase Auth checks again.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailError(email: string): string | undefined {
  if (!email.trim()) return "Enter your email address.";
  if (email.trim().length > 254 || !EMAIL_PATTERN.test(email.trim())) {
    return "Enter an email address in the format name@example.com.";
  }
  return undefined;
}

export function newPasswordErrors(
  password: string,
  confirm: string,
): { password?: string; confirm?: string } {
  const errors: { password?: string; confirm?: string } = {};
  if (!password) errors.password = "Enter a new password.";
  else if (password.length < PASSWORD_MIN_LENGTH) {
    errors.password = `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (!confirm) errors.confirm = "Enter the new password again.";
  else if (password && confirm !== password) errors.confirm = "The two passwords do not match.";
  return errors;
}
