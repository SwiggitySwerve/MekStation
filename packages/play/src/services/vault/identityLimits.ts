/** New passwords and local seats share the setup limit. Older versions
 * accepted identity passwords up to the API's 1 MiB request limit. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 512;
export const EXISTING_IDENTITY_PASSWORD_MAX_LENGTH = 1024 * 1024;
export const DISPLAY_NAME_MAX_LENGTH = 64;

/** Vault names can be longer than play allows. Keep the stored name intact
 * and never split a surrogate pair when fitting it into a seat or invitation. */
export function playName(name: string): string {
  return name
    .slice(0, DISPLAY_NAME_MAX_LENGTH)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd();
}

export function signInPasswordLimit(primary: boolean): number {
  return primary ? EXISTING_IDENTITY_PASSWORD_MAX_LENGTH : PASSWORD_MAX_LENGTH;
}

export function newPasswordError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH)
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  if (password.length > PASSWORD_MAX_LENGTH)
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters`;
  return null;
}
