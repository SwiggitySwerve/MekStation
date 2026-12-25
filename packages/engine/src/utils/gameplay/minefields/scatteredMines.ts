/**
 * Mines that fall from above: a Thunder bomb's over its hex and the six around
 * it, a FASCAM shell's in the hex where it lands, and those of a dispenser
 * (`mineLaying.ts`) (MegaMek 48fcb2f64
 * BombAttackHandler.java:335-347, ArtilleryWeaponDistantFireHandler.java:459-468,
 * MinefieldManager.java:119-222).
 *
 * A hex here holds one field, so another kind of field keeps its hex and gets
 * no such mines, where MegaMek keeps both. Everyone sees them fall; MegaMek
 * rolls for a side that has nobody in sight of the hex
 * (TWGameManager.java:8659-8704). So a hidden field that gets no mines, being of
 * another kind or already at full strength, shows by the hex left out.
 */
import type {
  GameSide,
  IHexCoordinate,
  IHexGrid,
  IRepresentedMinefieldState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { battleSides } from '../battleSides';
import { createMinefieldChangedEvent } from '../gameEvents/status';
import { appendEvent } from '../gameSessionEvents';
import { coordToKey } from '../hexMath';

/** Strength of a Thunder bomb's mines in each hex. */
export const THUNDER_DENSITY = 20;

/** What the field records of who knows it; nothing when everyone does. */
function knownTo(
  seenBy: readonly GameSide[] | undefined,
  before: IRepresentedMinefieldState | undefined,
  sides: readonly GameSide[],
): Pick<IRepresentedMinefieldState, 'hidden' | 'detectedBySides'> {
  if (!seenBy || (before && (!before.hidden || before.revealed))) return {};
  const knowing = sides.filter(
    (side) => seenBy.includes(side) || before?.detectedBySides?.includes(side),
  );
  return knowing.length === sides.length
    ? {}
    : { hidden: true, detectedBySides: knowing };
}

/** The most mines a hex holds (Minefield.java:78). */
export const MOST_DENSITY = 30;

/**
 * Adds conventional mines to each hex, up to the most a hex holds. With
 * `seenBy` only those sides know of them, and whoever knew of the field there;
 * a field everyone knew of stays in the open.
 */
export function layMines<Log extends ICombatLog>(
  log: Log,
  hexes: readonly IHexCoordinate[],
  {
    density,
    sourceUnitId,
    grid,
    seenBy,
  }: {
    readonly density: number;
    readonly sourceUnitId: string;
    readonly grid: IHexGrid | undefined;
    readonly seenBy?: readonly GameSide[];
  },
): Log {
  return hexes.reduce((next, { q, r }) => {
    const { minefields, phase, turn } = next.currentState;
    const key = coordToKey({ q, r });
    const field = minefields?.[key];
    const live = field && !field.detonated ? field : undefined;
    const strength = live ? (live.density ?? live.damagePerLeg) : 0;
    const otherKind = live && (live.type ?? 'conventional') !== 'conventional';
    if (grid?.hexes.has(key) === false || otherKind || strength >= MOST_DENSITY)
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
          density: Math.min(MOST_DENSITY, strength + density),
          source: 'event',
          ...knownTo(seenBy, live, battleSides(next.currentState.units)),
        },
        reason: 'laid',
        sourceUnitId,
      }),
    );
  }, log);
}
