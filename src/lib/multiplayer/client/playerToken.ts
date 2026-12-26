import type { IPlayerToken } from '@/types/multiplayer/Player';

import { decodeTokenFromWire } from '@/types/multiplayer/Player';
import { requestOk } from '@/utils/loadJson';

export interface MultiplayerTokenState {
  readonly wireToken: string;
  readonly token: IPlayerToken;
  readonly displayName: string;
}

export function buildWsUrl(matchId: string): string | null {
  if (typeof window === 'undefined') return null;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/api/multiplayer/socket?matchId=${encodeURIComponent(matchId)}`;
}

/** Signs in; an identity without a password needs none. */
export async function mintToken(
  password?: string,
): Promise<MultiplayerTokenState> {
  const res = await requestOk(
    'You could not be signed in',
    '/api/multiplayer/auth/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    },
  );

  const data = (await res.json()) as {
    token: string;
    playerId: string;
    displayName: string;
  };
  const decoded = decodeTokenFromWire(data.token);
  if (!decoded) throw new Error('Server returned a malformed token');

  return {
    wireToken: data.token,
    token: decoded,
    displayName: data.displayName,
  };
}
