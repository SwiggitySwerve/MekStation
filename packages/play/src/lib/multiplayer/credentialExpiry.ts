import { decodeTokenFromWire } from '@/types/multiplayer/Player';

/** The expiry the credential names, in epoch ms; NaN when it names none. */
export function credentialExpiry(wireToken: string): number {
  return Date.parse(decodeTokenFromWire(wireToken)?.expiresAt ?? '');
}

/** Whether the credential names an expiry that has passed. */
export function credentialExpired(wireToken: string): boolean {
  return credentialExpiry(wireToken) <= Date.now();
}
