/** The home door's answer to both a new page and a dropped connection. */
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';

import { decodeTokenFromWire } from '@/types/multiplayer/Player';

export interface IGuestSeat extends MultiplayerTokenState {
  readonly matchId: string;
  readonly roomCode: string;
  readonly campaignId?: string;
}

/** Null means the door answered and refused. A network failure says nothing. */
export async function guestSeat(
  signal?: AbortSignal,
): Promise<IGuestSeat | null> {
  const res = await fetch('/api/door/identity', { method: 'POST', signal });
  if (res.status === 403 || res.status === 409) return null;
  if (!res.ok) throw new Error('The host could not answer.');
  const { token: wireToken, ...data } = (await res.json()) as Omit<
    IGuestSeat,
    'token' | 'wireToken'
  > & { readonly token: string };
  const token = decodeTokenFromWire(wireToken);
  if (!token) throw new Error('The host sent an invalid sign-in.');
  return { ...data, wireToken, token };
}
