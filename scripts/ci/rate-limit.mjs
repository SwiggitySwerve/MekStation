/**
 * The core REST requests left in a GET /rate_limit body (the token's hourly
 * allowance, shared by every workflow on a GITHUB_TOKEN), or null when the
 * body holds no non-negative integer count. GitHub does not count the read
 * itself against the limit.
 */
export function coreRemaining(data) {
  const remaining = data.resources?.core?.remaining;
  return Number.isSafeInteger(remaining) && remaining >= 0 ? remaining : null;
}
