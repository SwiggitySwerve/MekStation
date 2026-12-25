/** The stored match as one of its members may read it. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { fogAccess } from './fogFrames';
import { recordIsClosed } from './fogMatchAdmission';

/**
 * While a match hides information, its list of units names every design and
 * pilot: a player gets the entries of their own side. The host runs the match
 * and gets all of them only when they do not play in it. What the players chose
 * in the lobby nobody reads here; each is told their own over their connection.
 */
export function matchMetaFor(
  { sealedPicks: _sealed, ...meta }: IMatchMeta,
  playerId: string,
): IMatchMeta {
  if (!recordIsClosed(meta) || !meta.unitBootstrap) return meta;
  const role = playerId === meta.hostPlayerId ? 'gm' : 'player';
  const access = fogAccess(meta, { principalId: playerId, role });
  if (access === 'all') return meta;
  const side = access === GameSide.Player ? 'player' : 'opponent';
  return {
    ...meta,
    unitBootstrap: meta.unitBootstrap.filter(
      (unit) => access !== 'watcher' && unit.side === side,
    ),
  };
}
