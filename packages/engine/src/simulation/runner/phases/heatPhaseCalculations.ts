import { type IUnitGameState, MovementType } from '@/types/gameplay';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';
import {
  getWeaponCoolingHeatModifier,
  getWeaponQuirks,
} from '@/utils/gameplay/quirkModifiers';
import { riscPulseShotHeat } from '@/utils/gameplay/riscPulseModule';

import type { IWeapon } from '../../ai/types';

import { MEDIUM_LASER_HEAT } from '../SimulationRunnerConstants';

/**
 * Resolve a per-unit weapon-heat total for the heat phase. When the
 * runner threaded `weaponsByUnit`, each weapon id fired this turn maps to
 * real catalog heat. Without hydration, legacy fixtures keep the synthetic
 * medium-laser fallback.
 */
export function computeWeaponHeat(
  weaponsFired: readonly string[],
  unitWeapons: readonly IWeapon[] | undefined,
  weaponQuirks?: Readonly<Record<string, readonly string[]>>,
  pulsed: ReadonlySet<string> = new Set(),
): number {
  if (!unitWeapons || unitWeapons.length === 0) {
    return weaponsFired.length * MEDIUM_LASER_HEAT;
  }
  let total = 0;
  for (const weaponId of weaponsFired) {
    const weapon = unitWeapons.find((w) => w.id === weaponId);
    const baseHeat = riscPulseShotHeat(
      weapon ? weapon.heat : MEDIUM_LASER_HEAT,
      pulsed.has(weaponId) ? 'Pulse' : undefined,
    );
    const quirks = [
      ...getWeaponQuirks(weaponQuirks, weaponId),
      ...getWeaponQuirks(weaponQuirks, weapon?.name ?? ''),
    ];
    total += Math.max(
      0,
      baseHeat + getWeaponCoolingHeatModifier(quirks, baseHeat),
    );
  }
  return total;
}

/** Legacy state-only runs can signal Sprint and Evade separately from Run. */
export function computeMovementHeat(unit: IUnitGameState): number {
  // Flying makes no heat (Entity.java:3997-4055, MegaMek 48fcb2f64).
  if (unit.combatState?.kind === 'aero') return 0;
  const type =
    unit.sprintedThisTurn === true ||
    unit.movementThisTurn === MovementType.Sprint
      ? MovementType.Sprint
      : unit.isEvading === true
        ? MovementType.Evade
        : unit.movementThisTurn;
  return calculateMovementHeat(type, unit.hexesMovedThisTurn);
}
