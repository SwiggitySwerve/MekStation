/** The stored match as one of its members may read it. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { fogAccess, leadsFoggedMatch } from './fogFrames';
import { recordIsClosed } from './fogMatchAdmission';

/**
 * Whether the full record stays closed to this player. The host of a battle
 * with hidden information reads it before the end only without a side in it.
 */
export function recordIsClosedTo(meta: IMatchMeta, playerId: string): boolean {
  return (
    recordIsClosed(meta) && !(meta.config && leadsFoggedMatch(meta, playerId))
  );
}

/**
 * While a match hides information, its list of units names every design and
 * pilot: a player gets the entries of their own side. The host runs the match
 * and gets all of them only when they do not play in it. What the players chose
 * in the lobby nobody reads here; each is told their own over their connection.
 * A mission's request fingerprint is a plain hash of all units: whoever knows
 * their own side could test guesses about the enemy against it.
 */
export function matchMetaFor(
  { sealedPicks: _sealed, ...meta }: IMatchMeta,
  playerId: string,
): IMatchMeta {
  if (!recordIsClosed(meta) || !meta.unitBootstrap) return meta;
  const role = playerId === meta.hostPlayerId ? 'gm' : 'player';
  const access = fogAccess(meta, { principalId: playerId, role });
  if (access === 'all') return meta;
  return {
    ...meta,
    unitBootstrap: meta.unitBootstrap.filter(({ side }) => side === access),
    ...(meta.coopMission && {
      coopMission: { ...meta.coopMission, requestFingerprint: '' },
    }),
  };
}
