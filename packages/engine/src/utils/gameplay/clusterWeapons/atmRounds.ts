/**
 * Ranges and points a missile of the rounds an ATM and an improved ATM fire,
 * the one owner for a player's battle, the simulator and the computer
 * (MegaMek 48fcb2f64 WeaponType.java:947-981, ATMHandler.java:78-91,
 * CLIATMHandler.java:93-103). Standard and Improved Inferno rounds are what
 * the launcher's own record says.
 */
import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';
import type {
  AirReach,
  AttackValues,
} from '@/types/gameplay/CombatWeaponTypes';

import { atmValues } from '../aerospace/airDamage';
import { flightRanges } from '../aerospace/flightRanges';
import { atmRound, findAvailableAmmoBin } from '../ammoTracking/state';
import { missileRackSize } from './missileRack';

interface IRound {
  readonly minRange: number;
  readonly shortRange: number;
  readonly mediumRange: number;
  readonly longRange: number;
  readonly points: number;
  /** How far it flies from an aircraft (WeaponType.java:1108-1118). */
  readonly airReach: AirReach;
}

const HIGH_EXPLOSIVE_RANGES = {
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
};

const ROUNDS: Readonly<Record<'he' | 'er' | 'imp', IRound>> = {
  he: { ...HIGH_EXPLOSIVE_RANGES, points: 3, airReach: 'short' },
  er: {
    minRange: 4,
    shortRange: 9,
    mediumRange: 18,
    longRange: 27,
    points: 1,
    airReach: 'extreme',
  },
  // CLIATM3.java:66 and its larger sisters.
  imp: { ...HIGH_EXPLOSIVE_RANGES, points: 1, airReach: 'medium' },
};

/**
 * What a bin, the next one when none is named, gives the launcher: its ranges
 * and the damage of a full salvo; undefined for another weapon and for rounds
 * that change neither.
 */
export function atmLoad(
  weapon: {
    readonly id: string;
    readonly name: string;
    readonly inFlight?: boolean;
    readonly attackValues?: AttackValues;
  },
  ammoState: IUnitGameState['ammoState'],
  named?: IAmmoSlotState,
):
  | (Omit<IRound, 'points' | 'airReach'> & {
      readonly damage: number;
      readonly extremeRange?: number;
      readonly attackValues?: AttackValues;
    })
  | undefined {
  const rack = missileRackSize(weapon.id, weapon.name);
  if (rack === undefined) return undefined;
  const bin =
    named ?? findAvailableAmmoBin(ammoState ?? {}, weapon.name, weapon.id);
  const round = bin && atmRound(bin);
  if (!round || round === 'iiw') return undefined;
  const { points, airReach, ...ranges } = ROUNDS[round];
  return {
    ...(weapon.inFlight ? flightRanges(airReach) : ranges),
    damage: points * rack,
    ...(weapon.attackValues
      ? { attackValues: atmValues(weapon.attackValues, round) }
      : {}),
  };
}
