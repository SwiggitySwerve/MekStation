/** Public invite details. A home listener is restricted to its own match. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { getDefaultMatchStore } from './getDefaultMatchStore';

export async function lobbyInvite(
  roomCode: string,
  matchId?: string,
): Promise<Pick<IMatchMeta, 'matchId' | 'status' | 'layout'> | null> {
  const lobby = await getDefaultMatchStore().getMatchByRoomCode(roomCode);
  if (!lobby || (matchId !== undefined && lobby.matchId !== matchId))
    return null;
  return { matchId: lobby.matchId, status: lobby.status, layout: lobby.layout };
}

export const INVITE_NOT_FOUND = {
  error: 'Invite code not found or expired',
} as const;
