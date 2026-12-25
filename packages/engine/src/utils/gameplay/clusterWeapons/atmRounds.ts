/**
 * Ranges and points a missile of the rounds an ATM and an improved ATM fire,
 * the one owner for a player's battle, the simulator and the computer
 * (MegaMek 48fcb2f64 WeaponType.java:947-981, ATMHandler.java:78-91,
 * CLIATMHandler.java:93-103). Standard and Improved Inferno rounds are what
 * the launcher's own record says.
 */
import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';

import { atmRound, findAvailableAmmoBin } from '../ammoTracking/state';
import { missileRackSize } from './missileRack';

const HIGH_EXPLOSIVE_RANGES = {
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
};

const ROUNDS = {
  he: { ...HIGH_EXPLOSIVE_RANGES, points: 3 },
  er: {
    minRange: 4,
    shortRange: 9,
    mediumRange: 18,
    longRange: 27,
    points: 1,
  },
  imp: { ...HIGH_EXPLOSIVE_RANGES, points: 1 },
};

/**
 * What a bin, the next one when none is named, gives the launcher: its ranges
 * and the damage of a full salvo; undefined for another weapon and for rounds
 * that change neither.
 */
export function atmLoad(
  weapon: { readonly id: string; readonly name: string },
  ammoState: IUnitGameState['ammoState'],
  named?: IAmmoSlotState,
): (typeof HIGH_EXPLOSIVE_RANGES & { readonly damage: number }) | undefined {
  const rack = missileRackSize(weapon.id, weapon.name);
  if (rack === undefined) return undefined;
  const bin =
    named ?? findAvailableAmmoBin(ammoState ?? {}, weapon.name, weapon.id);
  const round = bin && atmRound(bin);
  if (!round || round === 'iiw') return undefined;
  const { points, ...ranges } = ROUNDS[round];
  return { ...ranges, damage: points * rack };
}
