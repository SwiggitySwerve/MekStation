/** @spec docs/OPEN-WORK.md R2 and R5 — one short-lived request on this home connection. */
export const DEVICE_REQUEST_MS = 2 * 60_000;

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
