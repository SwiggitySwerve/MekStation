/** @spec docs/OPEN-WORK.md R2 and R5 — one short-lived request on this home connection. */
export const DEVICE_REQUEST_MS = 2 * 60_000;
/** An approval has its own pickup window, even on the last decision poll. */
export const DEVICE_PICKUP_MS = 2 * 60_000;
export const DEVICE_WAIT_MS = DEVICE_REQUEST_MS + DEVICE_PICKUP_MS;

export const INVITATION_CODE_HELP =
  'An invitation code works for an open lobby or a campaign.';
const DEVICE_RETRY_HELP = `Choose Ask to Join again. ${INVITATION_CODE_HELP}`;
export const DEVICE_DECLINED = `The host declined. Speak to them before you ask again. ${INVITATION_CODE_HELP}`;
/** Timeout and a missed pickup have the same public reply. */
export const DEVICE_APPROVAL_UNCONFIRMED = `We couldn’t confirm approval. ${DEVICE_RETRY_HELP}`;
export const GUEST_LIST_FULL = 'No more players can join.';
export const DEVICE_TRY_LATER = 'Too many requests. Try again in two minutes.';

export function deviceChallenge(
  nonce: string,
  authority: string,
  matchId: string,
  name: string,
): string {
  return JSON.stringify([
    'mekstation.home-device.v1',
    nonce,
    authority,
    matchId,
    name,
  ]);
}

export const HOME_RECORD_FEATURE = 'player_device_changed';
export const HOME_RECORD_FEATURE_HEADER = 'X-MekStation-Record-Features';
