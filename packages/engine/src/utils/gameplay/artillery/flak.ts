/**
 * Artillery fired at a unit in the air: whom, at what number, and where the
 * shell bursts. Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  IAttackerState,
  IHex,
  IHexCoordinate,
  IToHitModifier,
  IUnitGameState,
} from '@/types/gameplay';

import { MovementType, RangeBracket } from '@/types/gameplay';

import type { IBlastCell } from '../blastShape';
import type { IArtilleryWeapon } from './artilleryWeapons';

import { groundFireBlockedReason } from '../aerospace/flightAttack';
import { usesCoreArtillery } from '../coreRules';
import { isAirborneGameUnit } from '../groundToGround';
import { hexDistance } from '../hexMath';
import { unitAltitudeLevels } from '../physicalAttacks/elevation';
import { isAirborneVTOLOrWiGEForPhysicalAttack } from '../physicalAttacks/unitState';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { rangedTargetNumber } from '../toHit/aggregation';
import { calculateToHit } from '../toHit/calculate';
import { directFireBlockedReason, MAP_SHEET } from './artilleryToHit';
import { shellBlast } from './blast';

/** A shell that bursts in the air. */
export interface IFlak {
  readonly targetId: string;
  /** Aimed at an aircraft, else at a VTOL, WiGE or the like. */
  readonly aircraft?: true;
  /** An aircraft's altitude, else levels above the hex the shell reaches. */
  readonly altitude: number;
}

/** Whether a unit flies as something flak can hit (AreaEffectHelper.java:452). */
function flies(unit: IUnitGameState, hex: IHex | undefined): boolean {
  return (
    isAirborneGameUnit(unit) ||
    isAirborneVTOLOrWiGEForPhysicalAttack(
      unit,
      undefined,
      terrainFeaturesFromString(hex?.terrain ?? ''),
    )
  );
}

/** The units in the air over a hex that a gun of `side` may name. */
export function flakTargets(
  units: Readonly<Record<string, IUnitGameState>>,
  side: IUnitGameState['side'] | undefined,
  hex: IHexCoordinate,
  tile: IHex | undefined,
): readonly IUnitGameState[] {
  return Object.values(units).filter(
    (unit) =>
      unit.side !== side &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      hexDistance(unit.position, hex) === 0 &&
      flies(unit, tile),
  );
}

/** The burst aimed at a unit where it flies now. */
export function flakAt(target: IUnitGameState): IFlak {
  return {
    targetId: target.id,
    ...(isAirborneGameUnit(target) && { aircraft: true as const }),
    altitude: unitAltitudeLevels(target),
  };
}

/**
 * Why a gun cannot fire at a unit in the air: only a piece does, directly and
 * with sight. At an aircraft it has no shortest range and the range leaves its
 * altitude out (ComputeToHitIsImpossible.java:1183-1217). Infantry may, unlike
 * with its other weapons (:1665-1677).
 */
export function flakBlockedReason(
  { kind }: Pick<IArtilleryWeapon, 'kind'>,
  target: IUnitGameState,
  distance: number,
  hasSight: boolean,
): string | undefined {
  if (kind !== 'piece') return 'Only field artillery bursts in the air';
  if (!hasSight) return 'No line of sight to that unit';
  if (distance > MAP_SHEET)
    return `Artillery reaches units in the air up to ${MAP_SHEET} hexes`;
  return isAirborneGameUnit(target)
    ? groundFireBlockedReason(target)
    : directFireBlockedReason({ kind }, distance, RangeBracket.Short, true);
}

/** ComputeToHit.java:1908-1918. */
function altitudeModifier({ aircraft, altitude }: IFlak): number {
  if (!aircraft || altitude <= 3) return 0;
  return altitude <= 6 ? 1 : 2;
}

/**
 * The number: gunnery, the shooter's movement, abilities and quirks, +3 (+4
 * under the Core rule, CoreRulesArtillery.java:47), -2 for flak and the
 * aircraft's altitude. Heat, damage, a second target and how the target flies
 * do not count (ComputeToHit.java:1884-1922).
 */
export function flakToHit(input: {
  readonly attacker: IAttackerState;
  readonly weaponId: string;
  readonly range: number;
  readonly flak: IFlak;
  readonly optionalRules: readonly string[] | undefined;
}): {
  readonly toHitNumber: number;
  readonly modifiers: readonly IToHitModifier[];
} {
  const { attacker, flak } = input;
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
      movementType: attacker.movementType,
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
  const high = altitudeModifier(flak);
  const modifiers: IToHitModifier[] = [
    ...own.map(({ name, value, source, description }) => ({
      name,
      value,
      source,
      description,
    })),
    {
      name: 'Artillery at a unit in the air',
      value: usesCoreArtillery(input.optionalRules) ? 4 : 3,
      source: 'other',
    },
    { name: 'Flak', value: -2, source: 'other' },
    ...(high
      ? [{ name: 'Target altitude', value: high, source: 'other' as const }]
      : []),
  ];
  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}

/**
 * What the burst reaches. At an aircraft only its hex, at its altitude; at a
 * VTOL the blast of a shell, downward too (AreaEffectHelper.java:1141-1176).
 */
export function flakBlast(
  shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>,
  center: IHexCoordinate,
  hex: IHex,
  { aircraft, altitude }: IFlak,
): readonly IBlastCell[] {
  if (aircraft)
    return [
      { hex: center, level: altitude, damage: shell.damage, toBuilding: 0 },
    ];
  const level = hex.elevation + altitude;
  const cells = shellBlast(shell, center, { ...hex, elevation: level });
  return [
    ...cells,
    ...cells
      .filter((cell) => cell.level > level)
      .map((cell) => ({ ...cell, level: 2 * level - cell.level })),
  ];
}

/** Whether the unit is in the air at this level of the burst, to be hit by it. */
export function isInFlak(
  unit: IUnitGameState,
  hex: IHex,
  { level }: Pick<IBlastCell, 'level'>,
  { aircraft }: IFlak,
): boolean {
  if (isAirborneGameUnit(unit))
    return !!aircraft && unitAltitudeLevels(unit) === level;
  return (
    !aircraft &&
    flies(unit, hex) &&
    hex.elevation + unitAltitudeLevels(unit) === level
  );
}
