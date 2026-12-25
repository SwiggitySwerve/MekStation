/**
 * Mines that a Thunder bomb scatters over its hex and the six around it
 * (MegaMek 48fcb2f64 BombAttackHandler.java:335-347,
 * TWMinefieldManager.java:119-147).
 *
 * A hex here holds one field, so another kind of field keeps its hex and gets
 * no Thunder mines, where MegaMek keeps both. Everyone sees them fall; MegaMek
 * rolls for a side that has nobody in sight of the hex
 * (TWGameManager.java:8659-8704). So a hidden field that gets no mines, being of
 * another kind or already at full strength, shows by the hex left out.
 */
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { createMinefieldChangedEvent } from '../gameEvents/status';
import { appendEvent } from '../gameSessionEvents';
import { coordToKey, hexNeighbors } from '../hexMath';

/** Strength of the mines in each hex. */
export const THUNDER_DENSITY = 20;
/** The most mines a hex holds (Minefield.java:78). */
const MOST_DENSITY = 30;

export function layThunderMines<Log extends ICombatLog>(
  log: Log,
  center: IHexCoordinate,
  sourceUnitId: string,
  grid: IHexGrid,
): Log {
  return [center, ...hexNeighbors(center)].reduce((next, { q, r }) => {
    const { minefields, phase, turn } = next.currentState;
    const key = coordToKey({ q, r });
    const field = minefields?.[key];
    const live = field && !field.detonated ? field : undefined;
    const strength = live ? (live.density ?? live.damagePerLeg) : 0;
    const otherKind = live && (live.type ?? 'conventional') !== 'conventional';
    if (!grid.hexes.has(key) || otherKind || strength >= MOST_DENSITY)
      return next;
    return appendEvent(
      next,
      createMinefieldChangedEvent(next.id, next.events.length, turn, phase, {
        operation: 'add',
        hex: { q, r },
        minefield: {
          type: 'conventional',
          // It deals its density.
          damagePerLeg: 0,
          density: Math.min(MOST_DENSITY, strength + THUNDER_DENSITY),
          source: 'event',
        },
        reason: 'laid',
        sourceUnitId,
      }),
    );
  }, log);
}
