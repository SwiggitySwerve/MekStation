/**
 * What a multi-missile launcher (MML) is loaded with. Short-range missiles
 * cannot fly over an obstacle, so an indirect shot has long-range ones
 * (MegaMek 48fcb2f64a1b, ComputeToHitIsImpossible.java:1718-1725). A direct
 * shot has short-range missiles while there are any, unless the long-range
 * ones are asked for with the LRM mode (MMLWeapon.java:65-75: the load picks
 * the handler of any shot).
 */
import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';
import type {
  AttackValues,
  IWeaponFiringModes,
} from '@/types/gameplay/CombatWeaponTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { longRangeMissileValues } from './aerospace/airDamage';
import { flightRanges } from './aerospace/flightRanges';
import { findAvailableAmmoBin } from './ammoTracking/state';
import { atmLoad } from './clusterWeapons/atmRounds';
import { iNarcLoadedStatus } from './designatorMarkers';
import { weaponRangeProfile } from './range';
import { weaponTypeText } from './weaponTypeText';

type AmmoState = IUnitGameState['ammoState'];

/** The launcher itself, not its short-range ammunition. */
const MML = /(?<![a-z])mml[\s-]?(\d+)(?!\d|-srm)/i;

/** WeaponType.java:984-991. Each long-range missile does one point. */
const LONG_RANGE_MISSILES = {
  minRange: 6,
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
} as const;

/** The same from an aircraft in flight (WeaponType.java:1119-1127). */
const LONG_RANGE_MISSILES_IN_FLIGHT = flightRanges('long');

const longRangeLoad = (weapon: { readonly inFlight?: boolean }) =>
  weapon.inFlight ? LONG_RANGE_MISSILES_IN_FLIGHT : LONG_RANGE_MISSILES;

const longRangeValues = (weapon: {
  readonly attackValues?: AttackValues;
  readonly unguidedAttackValues?: AttackValues;
}) => ({
  ...(weapon.attackValues && {
    attackValues: longRangeMissileValues(weapon.attackValues),
  }),
  ...(weapon.unguidedAttackValues && {
    unguidedAttackValues: longRangeMissileValues(weapon.unguidedAttackValues),
  }),
});

function rackOf(weaponId: string, weaponName?: string): number | undefined {
  const rack = MML.exec(weaponTypeText(weaponId, weaponName))?.[1];
  return rack === undefined ? undefined : Number(rack);
}

export function isMultiMissileLauncher(
  weaponId: string,
  weaponName?: string,
): boolean {
  return rackOf(weaponId, weaponName) !== undefined;
}

/** The ammunition this shot of an MML takes; undefined for another weapon. */
export function mmlAmmunition(
  weaponId: string,
  weaponName: string | undefined,
  mode: WeaponFireMode | undefined,
  ammoState: AmmoState,
): string | undefined {
  const rack = rackOf(weaponId, weaponName);
  if (rack === undefined) return undefined;
  const [short, long] = [`mml-${rack}-srm`, `mml-${rack}-lrm`];
  if (mode === 'Indirect' || mode === 'LRM') return long;
  const hasRounds = (type: string) =>
    findAvailableAmmoBin(ammoState ?? {}, type, weaponId) !== null;
  return !hasRounds(short) && hasRounds(long) ? long : short;
}

/**
 * The modes of an MML; undefined for another weapon. The LRM mode is offered
 * while there are rounds of both kinds, or when no bin is known: with one
 * kind left, a direct shot has that one.
 */
export function mmlFireModes(
  weaponId: string,
  weaponName: string | undefined,
  ammoState?: AmmoState,
): readonly WeaponFireMode[] | undefined {
  const rack = rackOf(weaponId, weaponName);
  if (rack === undefined) return undefined;
  const loaded = (kind: 'srm' | 'lrm') =>
    ammoState === undefined ||
    findAvailableAmmoBin(ammoState, `mml-${rack}-${kind}`, weaponId) !== null;
  return loaded('srm') && loaded('lrm')
    ? ['Direct', 'LRM', 'Indirect']
    : ['Direct', 'Indirect'];
}

/**
 * An MML with no long-range missiles left has no indirect shot
 * (ComputeToHitIsImpossible.java:1718-1725). False for another weapon.
 */
export function mmlOutOfIndirectRounds(
  weaponId: string,
  weaponName: string | undefined,
  ammoState: AmmoState,
): boolean {
  const long = mmlAmmunition(weaponId, weaponName, 'Indirect', ammoState);
  return (
    long !== undefined &&
    findAvailableAmmoBin(ammoState ?? {}, long, weaponId) === null
  );
}

function longRangeRack(
  weapon: { readonly id: string; readonly name: string },
  mode: WeaponFireMode | undefined,
  ammoState: AmmoState,
): number | undefined {
  const ammunition = mmlAmmunition(weapon.id, weapon.name, mode, ammoState);
  return ammunition?.endsWith('lrm')
    ? rackOf(weapon.id, weapon.name)
    : undefined;
}

/**
 * The two loads the computer chooses between; undefined for another weapon and
 * for a launcher already loaded with long-range missiles. The short-range load
 * is no fire mode, so naming it is the launcher's default.
 */
export function mmlFiringModes(weapon: {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  readonly heat: number;
  readonly longRange: number;
  readonly inFlight?: boolean;
}): IWeaponFiringModes | undefined {
  const rack = rackOf(weapon.id, weapon.name);
  if (
    rack === undefined ||
    weapon.longRange === longRangeLoad(weapon).longRange
  )
    return undefined;
  const load = (id: string, damage: number, kind: 'srm' | 'lrm') => ({
    id,
    damage,
    heat: weapon.heat,
    shotsPerTurn: 1,
    ammoWeaponType: `mml-${rack}-${kind}`,
  });
  return {
    kind: 'ammo-mode',
    defaultModeId: 'srm',
    modes: [load('srm', weapon.damage, 'srm'), load('LRM', rack, 'lrm')],
  };
}

/**
 * The weapon as this shot fires it, with the missiles it is loaded with: an
 * MML's long-range ones, or the round of an ATM.
 */
export function loadedWeapon<
  T extends {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
    readonly minRange: number;
    readonly shortRange: number;
    readonly mediumRange: number;
    readonly longRange: number;
    readonly inFlight?: boolean;
    readonly attackValues?: AttackValues;
    readonly unguidedAttackValues?: AttackValues;
    readonly ammoWeaponType?: string;
    readonly firingModes?: unknown;
  },
>(weapon: T, mode: WeaponFireMode | undefined, ammoState?: AmmoState): T {
  const atm = atmLoad(weapon, ammoState);
  if (atm) return { ...weapon, ...atm };
  const rack = longRangeRack(weapon, mode, ammoState);
  if (rack === undefined) return weapon;
  return {
    ...weapon,
    ...longRangeLoad(weapon),
    ...longRangeValues(weapon),
    damage: rack,
    ammoWeaponType: `mml-${rack}-lrm`,
    firingModes: undefined,
  };
}

/** The same for an entry of the list a player fires from. */
export function loadedStatus(
  weapon: IWeaponStatus,
  ammoState: AmmoState,
): IWeaponStatus {
  const atm = atmLoad(weapon, ammoState);
  if (atm) {
    const { attackValues, damage, ...ranges } = atm;
    return {
      ...weapon,
      damage,
      attackValues,
      ranges: weaponRangeProfile(ranges),
    };
  }
  const rack = longRangeRack(weapon, weapon.mode, ammoState);
  if (rack === undefined) return iNarcLoadedStatus(weapon, ammoState);
  return {
    ...weapon,
    ...longRangeValues(weapon),
    damage: rack,
    ranges: weaponRangeProfile(longRangeLoad(weapon)),
  };
}
