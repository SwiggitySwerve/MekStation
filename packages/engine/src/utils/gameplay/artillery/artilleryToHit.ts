/**
 * Target numbers of artillery fired directly at a hex. Rules: RULES.md.
 * MegaMek 48fcb2f64a1b.
 */
import type { IAttackerState, IToHitModifier } from '@/types/gameplay';
import type { RangedRules } from '@/types/gameplay/HouseRules';

import { MovementType, RangeBracket } from '@/types/gameplay';

import type { IArtilleryWeapon } from './artilleryWeapons';

import { rangedTargetNumber } from '../toHit/aggregation';
import { calculateToHit } from '../toHit/calculate';

/** A shell needs 7 hexes to arm (ComputeToHitIsImpossible.java:1183-1209). */
const DIRECT_MINIMUM = 7;
/** One map sheet: beyond it a piece fires indirectly. */
export const MAP_SHEET = 17;
/** TWRulesArtillery.java; CoreRulesArtillery.java has it for every shot. */
export const DIRECT_FIRE_MODIFIER = 4;

/**
 * Why the weapon cannot fire at a hex over this distance. A piece needs no
 * sight of it; a cannon needs its own or, with `hasSight` too, a friend's.
 */
export function directFireBlockedReason(
  { kind }: Pick<IArtilleryWeapon, 'kind'>,
  distance: number,
  rangeBracket: RangeBracket,
  hasSight: boolean,
): string | undefined {
  if (kind === 'cruise') return 'A cruise missile only fires at far targets';
  if (kind === 'cannon') {
    if (rangeBracket === RangeBracket.OutOfRange) return 'Out of range';
    return hasSight ? undefined : 'No line of sight to that hex';
  }
  if (distance < DIRECT_MINIMUM)
    return `Artillery fires at ${DIRECT_MINIMUM} hexes or more`;
  if (distance > MAP_SHEET)
    return `Artillery fires directly up to ${MAP_SHEET} hexes`;
  return undefined;
}

/**
 * Direct fire of a piece: the gunner's number, +4 and the shooter's own
 * modifiers, none for range (ComputeToHit.java:1851-1952). A cannon has range
 * modifiers instead. The hex that cannot move gives neither a bonus.
 */
export function artilleryDirectToHit(input: {
  readonly kind: IArtilleryWeapon['kind'];
  readonly rangeBracket: RangeBracket;
  readonly minRange?: number;
  readonly attacker: IAttackerState;
  readonly rules?: RangedRules;
  readonly range: number;
  readonly weaponId?: string;
  readonly interveningTerrain: readonly IToHitModifier[];
}): {
  readonly toHitNumber: number;
  readonly modifiers: readonly IToHitModifier[];
} {
  const cannon = input.kind === 'cannon';
  const { modifiers: own } = calculateToHit({
    rules: input.rules,
    attacker: input.attacker,
    target: {
      movementType: MovementType.Stationary,
      hexesMoved: 0,
      prone: false,
      immobile: false,
      partialCover: false,
    },
    rangeBracket: cannon ? input.rangeBracket : RangeBracket.Short,
    range: input.range,
    minRange: cannon ? input.minRange : undefined,
    weaponId: input.weaponId,
  });
  const modifiers: IToHitModifier[] = [
    ...own.map(({ name, value, source, description }) => ({
      name,
      value,
      source,
      description,
    })),
    ...(cannon
      ? []
      : [
          {
            name: 'Artillery direct fire',
            value: DIRECT_FIRE_MODIFIER,
            source: 'other' as const,
          },
        ]),
    ...input.interveningTerrain,
  ];
  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}
