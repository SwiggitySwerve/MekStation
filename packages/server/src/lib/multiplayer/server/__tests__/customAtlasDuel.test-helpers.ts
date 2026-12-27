import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { getUnitRepository } from '@/services/units/UnitRepository';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

export const AT = '3025-09-15T00:00:00.000Z';

/**
 * The unit of the duel, saved as a custom unit: the default bootstrap's
 * catalog refs do not resolve in a jest process.
 */
export function persistCustomAtlas(
  variant: string,
  variantName: string,
  notes: string,
): string {
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant,
    data: { ...atlas, id: 'ignored-inner-id', variant: variantName },
    notes,
  });
  if (!created.success || !created.data) {
    throw new Error(
      `custom unit create failed: ${created.error?.message ?? 'unknown'}`,
    );
  }
  return created.data.id;
}

/** Two of the unit, one a side, on a small map. */
export function atlasDuelMeta(
  matchId: string,
  unitSuffix: string,
  unitRef: string,
): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
    unitBootstrap: [
      {
        unitId: `player-1-${unitSuffix}`,
        unitRef,
        side: 'player',
        pilotRef: 'pilot-player',
        gunnery: 3,
        piloting: 4,
        startHex: { q: -2, r: 0 },
      },
      {
        unitId: `opponent-1-${unitSuffix}`,
        unitRef,
        side: 'opponent',
        pilotRef: 'pilot-opponent',
        gunnery: 4,
        piloting: 5,
        startHex: { q: 2, r: 0 },
      },
    ],
  };
}
