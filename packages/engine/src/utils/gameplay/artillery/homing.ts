/**
 * Homing artillery rounds and the TAG mark they follow. Rules: RULES.md.
 * MegaMek 48fcb2f64a1b.
 */
import type {
  IAmmoSlotState,
  IHexCoordinate,
  IToHitModifier,
  IUnitGameState,
} from '@/types/gameplay';

import { hexDistance } from '../hexMath';
import { getUnitOperability } from '../unitOperability';

/** How far from the aimed hex a round still finds its mark (Compute.java:147). */
export const HOMING_RADIUS = 8;

/** What everyone in the aimed hex takes (ArtilleryWeaponDistantHomingHandler.java). */
export const HOMING_SPLASH = { damage: 5, falloff: 10 } as const;

/** The number of a homing round; gunner, range and target do not count. */
export const HOMING_TO_HIT = {
  toHitNumber: 4,
  modifiers: [
    { name: 'Homing shot', value: 4, source: 'other' },
  ] as readonly IToHitModifier[],
} as const;

type Bins = Record<string, IAmmoSlotState>;

/** By the bin's name: `isarrowivhomingammo-registry`, `clarrowivhomingammo-registry`. */
function isHomingBin({ binId }: Pick<IAmmoSlotState, 'binId'>): boolean {
  return /arrow-?iv-?homing/i.test(binId);
}

/** Whether the unit has homing rounds left to choose. */
export function hasHomingRounds(bins: Readonly<Bins> | undefined): boolean {
  return Object.values(bins ?? {}).some(
    (bin) => isHomingBin(bin) && bin.remainingRounds > 0,
  );
}

/** The bins an artillery shot may draw from: homing rounds, or all others. */
export function binsForShot(bins: Bins, homing: boolean | undefined): Bins {
  return Object.fromEntries(
    Object.entries(bins).filter(([, bin]) => isHomingBin(bin) === !!homing),
  );
}

/**
 * The enemy unit the round follows: one that TAG marked this turn within 8
 * hexes of the aimed hex. Between several it is the one the order names, else
 * the one nearest to the aimed hex.
 */
export function homingTarget(
  units: Readonly<Record<string, IUnitGameState>>,
  attackerId: string,
  hex: IHexCoordinate,
  preferredId?: string,
): IUnitGameState | undefined {
  const side = units[attackerId]?.side;
  return Object.values(units)
    .filter(
      (unit) =>
        unit.tagDesignated &&
        unit.side !== side &&
        getUnitOperability(unit).onField &&
        hexDistance(unit.position, hex) <= HOMING_RADIUS,
    )
    .sort(
      (a, b) =>
        Number(b.id === preferredId) - Number(a.id === preferredId) ||
        hexDistance(a.position, hex) - hexDistance(b.position, hex),
    )[0];
}
