/** The app selects a saved game before the browser opens the host's door. */
export const WELCOME_PATH = '/door/enter';
export const WELCOME_PASS = /^[\w-]{43}$/;

export function welcomePath(pass: string, matchId: string): string {
  return `${WELCOME_PATH}?pass=${pass}&game=${encodeURIComponent(matchId)}`;
}

/** Older apps sent the link without naming a game. */
export function readWelcome(
  query: string,
): { pass: string; matchId?: string } | null {
  const link = /^\?pass=([^&]+)(?:&game=([\w-]+))?$/.exec(query);
  if (!link?.[1] || !WELCOME_PASS.test(link[1])) return null;
  return { pass: link[1], matchId: link[2] };
}
