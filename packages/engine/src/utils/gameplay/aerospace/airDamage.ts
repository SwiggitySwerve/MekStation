/**
 * What a rack, an autocannon burst or a cluster round of an aircraft in flight
 * deals. In the air nothing rolls on the cluster table: such a weapon has a
 * fixed attack value in each bracket, which lands in groups (MegaMek 48fcb2f64
 * WeaponHandler.java:603-612, :1129-1140, :1466-1504, :2103-2118). A gun that
 * lands in one blow keeps its own damage, as on the ground (:1038).
 */
import type {
  IAmmoSlotState,
  IUnitGameState,
  WeaponFireMode,
} from '@/types/gameplay';
import type {
  AirReach,
  AttackValues,
  IWeapon,
} from '@/types/gameplay/CombatWeaponTypes';

import { weaponAttackValues } from '@/utils/construction/equipmentBV/weaponAttackValues';

import { isRotaryAutocannon, isUltraAutocannon } from '../autocannonModes';
import { clusterRackSize } from '../clusterWeapons/missileRack';
import { isFragmentationBin } from '../fragmentation';
import { flightRanges } from './flightRanges';
import { isInFlight } from './flightStatus';

/** How a value lands: five points at a time, or in two halves. */
type AirGroups = 'fives' | 'halves';

const GROUP = 5;

type Guided = Pick<
  IWeapon,
  'hasArtemisIV' | 'hasPrototypeArtemisIV' | 'hasArtemisV'
>;

/**
 * The attack values of the gun an aircraft is built with, and those it has
 * once its Artemis system is gone. An ATM holds standard rounds and a
 * multi-missile launcher short-range missiles until they are loaded with
 * others. None for a gun without any value, which keeps the damage it has.
 */
export function builtAttackValues(
  id: string,
  weapon: Guided,
): Pick<IWeapon, 'attackValues' | 'unguidedAttackValues'> {
  const link = weapon.hasArtemisV
    ? 'v'
    : weapon.hasArtemisIV
      ? 'iv'
      : weapon.hasPrototypeArtemisIV
        ? 'proto'
        : undefined;
  const values = (links: Parameters<typeof weaponAttackValues>[2]) => {
    const found = weaponAttackValues(id, 1, links);
    if (!found?.some((value) => value > 0)) return undefined;
    return /atm/i.test(id) ? atmValues(found, 'standard') : found;
  };
  const attackValues = values([link]);
  return attackValues
    ? {
        attackValues,
        ...(link ? { unguidedAttackValues: values([]) } : {}),
      }
    : {};
}

/**
 * The attack values of an ATM with these rounds, from its standard ones, which
 * its medium value always tells (ATMHandler.java:134-161).
 */
export function atmValues(
  [, standard]: AttackValues,
  round: 'standard' | 'he' | 'er' | 'imp',
): AttackValues {
  const half = Math.ceil(standard / 2);
  switch (round) {
    case 'he':
      return [standard + half, 0, 0, 0];
    case 'er':
      return [half, half, half, half];
    case 'imp':
      return [half, 0, 0, 0];
    default:
      return [standard, standard, 0, 0];
  }
}

/** Short-range missiles count twice (MissileWeaponHandler.java:390-392). */
export const longRangeMissileValues = ([
  ,
  medium,
  long,
  extreme,
]: AttackValues): AttackValues => [medium, medium, long, extreme];

interface IAirShot {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly mode?: WeaponFireMode;
  /** Set only while the shooter is in flight. */
  readonly attackValues?: AttackValues;
  readonly shotsFired: number;
  readonly clusterRound: boolean;
  /** The bin the shot draws from. */
  readonly bin?: Pick<IAmmoSlotState, 'munition'> | null;
}

/** Undefined for a gun that lands in one blow. */
function groupsOf(shot: IAirShot): AirGroups | undefined {
  const { weaponId, weaponName } = shot;
  if (isRotaryAutocannon(weaponId, weaponName)) return 'fives';
  // UltraWeaponHandler.java:300-312, whatever the number of shots; a rapid-fire
  // autocannon is one of them (RapidFireACWeaponHandler.java:141).
  if (isUltraAutocannon(weaponId, weaponName) || shot.shotsFired > 1)
    return 'halves';
  return shot.clusterRound || clusterRackSize(weaponId, weaponName)
    ? 'fives'
    : undefined;
}

function bracketAt(distance: number): AirReach {
  const { shortRange, mediumRange, longRange } = flightRanges('extreme');
  if (distance <= shortRange) return 'short';
  if (distance <= mediumRange) return 'medium';
  return distance <= longRange ? 'long' : 'extreme';
}

const INDEX = { short: 0, medium: 1, long: 2, extreme: 3 } as const;

/**
 * The attack value of this shot and how it lands; undefined for a shot that
 * deals damage as on the ground. A platoon on the ground takes that from every
 * weapon (MissileWeaponHandler.java:877-881), and infernos, fragmentation
 * missiles and flamers set to heat go by their own rules
 * (SRMInfernoHandler.java, LRMFragHandler.java, FlamerHandler.java).
 */
export function airAttackValue(
  shot: IAirShot,
  target: Pick<IUnitGameState, 'combatState' | 'destroyed'>,
  distance: number,
): { readonly value: number; readonly groups: AirGroups } | undefined {
  if (!shot.attackValues || shot.mode === 'Heat') return undefined;
  if (isFragmentationBin(shot.bin)) return undefined;
  if (!isInFlight(target) && target.combatState?.kind === 'platoon')
    return undefined;
  const groups = groupsOf(shot);
  return (
    groups && { value: shot.attackValues[INDEX[bracketAt(distance)]], groups }
  );
}

/** `points`, what is left of the value, in groups; none for nothing. */
export function attackValueGroups(
  points: number,
  groups: AirGroups,
): readonly number[] {
  const group = groups === 'halves' ? Math.ceil(points / 2) : GROUP;
  return Array.from({ length: Math.ceil(points / group) || 0 }, (_, index) =>
    Math.min(group, points - index * group),
  );
}
