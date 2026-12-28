// Field checks for the Create user form: run in the browser before submitting and again in
// the Server Function. The database and Supabase Auth check again (kickoff §7.4).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DISPLAY_NAME_MAX = 100;
export const POSITION_MAX = 100;

export interface NewUserInput {
  email: string;
  displayName: string;
  roleId: string;
  /** Optional: empty means the position follows the role. */
  position: string;
}

export type NewUserFieldErrors = Partial<Record<keyof NewUserInput, string>>;

/** Trims the fields and lowercases the email, as the database stores it. */
export function readNewUser(form: FormData): NewUserInput {
  return {
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    displayName: String(form.get("displayName") ?? "").trim(),
    roleId: String(form.get("roleId") ?? "").trim(),
    position: String(form.get("position") ?? "").trim(),
  };
}

export function newUserErrors(input: NewUserInput): NewUserFieldErrors {
  const errors: NewUserFieldErrors = {};
  if (!input.email) errors.email = "Enter the user's email address.";
  else if (input.email.length > 254 || !EMAIL_PATTERN.test(input.email)) {
    errors.email = "Enter an email address in the format name@example.com.";
  }
  if (!input.displayName) errors.displayName = "Enter the user's display name.";
  else if (input.displayName.length > DISPLAY_NAME_MAX) {
    errors.displayName = `Use ${DISPLAY_NAME_MAX} characters or fewer.`;
  }
  if (!input.roleId) errors.roleId = "Choose a role.";
  else if (!UUID.test(input.roleId)) errors.roleId = "Choose a role from the list.";
  if (input.position.length > POSITION_MAX) {
    errors.position = `Use ${POSITION_MAX} characters or fewer.`;
  }
  return errors;
}
