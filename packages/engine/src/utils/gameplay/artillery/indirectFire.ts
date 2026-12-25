/**
 * Indirect fire of artillery: reach, flight, adjusted fire and target numbers.
 * Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  IAttackerState,
  IGameEvent,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexCoordinate,
  IMovementDeclaredPayload,
  IToHitModifier,
} from '@/types/gameplay';

import { GameEventType, MovementType, RangeBracket } from '@/types/gameplay';

import type { IArtilleryWeapon } from './artilleryWeapons';

import { usesCoreArtillery } from '../coreRules';
import { hexEquals } from '../hexMath';
import { hasSPA } from '../spaModifiers';
import { rangedTargetNumber } from '../toHit/aggregation';
import { calculateToHit } from '../toHit/calculate';
import { isSupportShot } from './artillerySupport';
import { DIRECT_FIRE_MODIFIER, MAP_SHEET } from './artilleryToHit';

/** TWRulesArtillery.java: beyond one map sheet. */
const INDIRECT_FIRE_MODIFIER = 7;

/** Last hex of each flight time in map sheets (Compute.java:7928-7945). */
const FLIGHT_SHEETS = [1, 8, 15, 21, 26];
/** A cruise missile covers five map sheets a turn. */
const CRUISE_SHEETS_A_TURN = 5;

type Reach = Pick<IArtilleryWeapon, 'kind' | 'mapSheets'>;

/** Whether the shot at this distance goes over the horizon and lands later. */
export function firesIndirectly({ kind }: Reach, distance: number): boolean {
  return kind !== 'cannon' && distance > MAP_SHEET;
}

/** The longest shot in hexes; Oblique Artilleryman adds a tenth (ArtilleryRange.java:88-91). */
export function indirectReach(
  { mapSheets }: Reach,
  abilities: readonly string[],
): number {
  const hexes = mapSheets * MAP_SHEET;
  return hasSPA(abilities, 'oblique_artillery')
    ? Math.ceil(hexes * 1.1)
    : hexes;
}

/** Turns in the air after the turn that follows the shot. */
export function flightTurns({ kind }: Reach, distance: number): number {
  if (kind === 'cruise')
    return 1 + Math.floor(distance / MAP_SHEET / CRUISE_SHEETS_A_TURN);
  const turns = FLIGHT_SHEETS.findIndex(
    (sheets) => distance <= sheets * MAP_SHEET,
  );
  return turns < 0 ? FLIGHT_SHEETS.length : turns;
}

/** Whether an order's shells are in the air for a turn or more. */
export function isIndirectOrder({
  weaponAttacks,
}: Pick<IHexAttackDeclaredPayload, 'weaponAttacks'>): boolean {
  return weaponAttacks.some(({ landsTurn }) => landsTurn !== undefined);
}

/** What a unit's earlier indirect shots at a hex are worth now. */
export interface IAdjustedFire {
  /** One of them hit, and the unit has not moved since. */
  readonly zeroedIn: boolean;
  /** Misses a friend saw land. */
  readonly corrections: number;
  /** One of its observers was a Forward Observer, or had a comm implant. */
  readonly forwardObserver: boolean;
  readonly commImplant: boolean;
}

/**
 * Read the unit's fire at the hex from the log (ArtilleryTracker.java), or that
 * of the battery off the map, which `callers` call in and which never moves.
 */
export function adjustedFire(
  events: readonly IGameEvent[],
  unitId: string,
  hex: IHexCoordinate,
  callers?: ReadonlySet<string>,
): IAdjustedFire {
  const isOwn = (shot: IHexAttackResolvedPayload): boolean =>
    callers
      ? isSupportShot(shot) && callers.has(shot.attackerId)
      : !isSupportShot(shot) && shot.attackerId === unitId;
  let zeroedIn = false;
  let corrections = 0;
  let forwardObserver = false;
  let commImplant = false;
  for (const { type, payload } of events) {
    if (type === GameEventType.MovementDeclared) {
      const move = payload as IMovementDeclaredPayload;
      // MovePathHandler.java:865-869.
      if (!callers && move.unitId === unitId && move.mpUsed > 0)
        zeroedIn = false;
    } else if (type === GameEventType.HexAttackResolved) {
      const shot = payload as IHexAttackResolvedPayload;
      if (!isOwn(shot) || shot.firedTurn === undefined) continue;
      if (shot.homing) continue;
      if (!shot.hit && shot.spotter) {
        forwardObserver ||= !!shot.spotter.forwardObserver;
        commImplant ||= !!shot.spotter.commImplant;
      }
      if (!hexEquals(shot.hex, hex)) continue;
      if (shot.hit) {
        zeroedIn = true;
        corrections = 0;
      } else if (shot.spotter && !zeroedIn) corrections += 1;
    }
  }
  return { zeroedIn, corrections, forwardObserver, commImplant };
}

const SPOTTER_NAMES = {
  gunnery: 'Spotter gunnery',
  forwardObserver: 'Forward Observer',
  commImplant: 'Spotter comm implant',
} as const;

/** The friend that watches the shell land. */
export interface IShellSpotter {
  readonly gunnery: number;
  readonly forwardObserver: boolean;
  readonly commImplant: boolean;
}

function spotterModifiers({
  gunnery,
  forwardObserver,
  commImplant,
}: Partial<IShellSpotter>): readonly IToHitModifier[] {
  const skill = gunnery === undefined ? 0 : Math.trunc((gunnery - 4) / 2);
  return [
    { name: SPOTTER_NAMES.gunnery, value: skill },
    { name: SPOTTER_NAMES.forwardObserver, value: forwardObserver ? -2 : 0 },
    { name: SPOTTER_NAMES.commImplant, value: commImplant ? -1 : 0 },
  ]
    .filter(({ value }) => value !== 0)
    .map((modifier) => ({ ...modifier, source: 'other' as const }));
}

interface ITargetNumber {
  readonly toHitNumber: number;
  readonly modifiers: readonly IToHitModifier[];
}

const total = (modifiers: readonly IToHitModifier[]): ITargetNumber => ({
  toHitNumber: rangedTargetNumber(modifiers),
  modifiers,
});

/**
 * The number when the gun fires: gunnery, +7 (+4 under the Core rule,
 * CoreRulesArtillery.java), the pilot's abilities and the unit's quirks
 * (ComputeToHit.java:1820-1829, 1965-2031). Heat, movement and damage do not
 * count. A hex this unit has hit is hit again.
 */
export function artilleryIndirectToHit(input: {
  readonly attacker: IAttackerState;
  readonly weaponId: string;
  readonly range: number;
  readonly adjusted: IAdjustedFire;
  readonly optionalRules: readonly string[] | undefined;
}): ITargetNumber {
  const { attacker, adjusted } = input;
  if (adjusted.zeroedIn)
    return {
      toHitNumber: 2,
      modifiers: [
        { name: 'Hex already hit by this unit', value: 2, source: 'other' },
      ],
    };
  const { modifiers: own } = calculateToHit({
    attacker: {
      gunnery: attacker.gunnery,
      abilities: attacker.abilities,
      unitQuirks: attacker.unitQuirks,
      weaponQuirks: attacker.weaponQuirks,
      weaponType: attacker.weaponType,
      weaponCategory: attacker.weaponCategory,
      designatedWeaponType: attacker.designatedWeaponType,
      designatedWeaponCategory: attacker.designatedWeaponCategory,
      movementType: MovementType.Stationary,
      heat: 0,
      damageModifiers: [],
    },
    target: {
      movementType: MovementType.Stationary,
      hexesMoved: 0,
      prone: false,
      immobile: false,
      partialCover: false,
    },
    rangeBracket: RangeBracket.Short,
    range: input.range,
    weaponId: input.weaponId,
  });
  const oblique = hasSPA(attacker.abilities ?? [], 'oblique_attacker');
  const base = usesCoreArtillery(input.optionalRules)
    ? DIRECT_FIRE_MODIFIER
    : INDIRECT_FIRE_MODIFIER;
  return total([
    ...own.map(({ name, value, source, description }) => ({
      name,
      value,
      source,
      description,
    })),
    {
      name: 'Artillery indirect fire',
      value: base - (oblique ? 1 : 0),
      source: 'other',
    },
    ...(adjusted.corrections
      ? [
          {
            name: 'Adjusted fire',
            value: -adjusted.corrections,
            source: 'other' as const,
          },
          ...spotterModifiers(adjusted),
        ]
      : []),
  ]);
}

/**
 * The number when the shell lands. Once fire at the hex is adjusted, the
 * friend watching now replaces the observers of earlier shots
 * (ArtilleryWeaponDistantFireHandler.java:225-275).
 */
export function numberOnLanding(
  fired: ITargetNumber,
  adjusted: IAdjustedFire,
  spotter: IShellSpotter | undefined,
): ITargetNumber {
  if (!spotter || !(adjusted.zeroedIn || adjusted.corrections)) return fired;
  const names: readonly string[] = Object.values(SPOTTER_NAMES);
  return total([
    ...fired.modifiers.filter(({ name }) => !names.includes(name)),
    ...spotterModifiers(spotter),
  ]);
}
