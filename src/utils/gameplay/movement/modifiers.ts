/**
 * Movement Modifiers
 */

import type {
  IEnvironmentalConditions,
  MovementHeatProfile,
  MovementMotiveMode,
} from '@/types/gameplay';

import {
  EVADE_HEAT_BONUS,
  JUMP_HEAT,
  RUN_HEAT,
  SPRINT_HEAT,
  WALK_HEAT,
} from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import {
  calculateAttackerMovementModifier as attackerMovementDetail,
  calculateTMM as calculateTargetMovementModifier,
} from '@/utils/gameplay/toHit/movementModifiers';

import { partialWingJumpBonusInAtmosphere } from './movementCapability';

function motiveModeGeneratesMovementHeat(
  movementMode: MovementMotiveMode | undefined,
): boolean {
  return movementMode === undefined || movementMode === 'walk';
}

function heatProfileGeneratesMovementHeat(
  movementHeatProfile: MovementHeatProfile | undefined,
  movementMode: MovementMotiveMode | undefined,
): boolean {
  if (movementHeatProfile === 'none') {
    return false;
  }
  if (movementHeatProfile === 'mek') {
    return true;
  }
  return motiveModeGeneratesMovementHeat(movementMode);
}

function isMekSwimMovementMode(
  movementMode: MovementMotiveMode | undefined,
): boolean {
  return movementMode === 'biped_swim' || movementMode === 'quad_swim';
}

function calculateAirMekMovementHeat(
  movementType: MovementType,
  hexesMoved: number,
): number | null {
  if (movementType === MovementType.Stationary) {
    return 0;
  }
  if (movementType === MovementType.Walk || movementType === MovementType.Run) {
    return Math.round(Math.max(hexesMoved, 3) / 3);
  }
  return null;
}

/**
 * Options for `calculateMovementHeat`.
 *
 * Audit 2026-06-09 B-3: the previous 3rd parameter was a
 * `MovementMotiveMode | number` union, which forced every caller to choose
 * between the motive-mode gate and the Partial Wing jump bonus — the
 * projection dropped the wing bonus while validateMovement/MoveAI dropped
 * the motive-mode gate. A single options object lets every caller pass the
 * full capability state so projection and engine compute identical heat.
 */
export interface IMovementHeatOptions {
  /** Chassis/squad motive mode; non-Mek modes generate no engine heat. */
  readonly movementMode?: MovementMotiveMode;
  /** Rules-level movement heat source (mek / airmek / none). */
  readonly movementHeatProfile?: MovementHeatProfile;
  /** Partial Wing jump-heat reduction, subtracted before the 3-heat floor. */
  readonly partialWingJumpBonus?: number;
  /** Air the jump happens in; thinner air leaves less wing bonus. */
  readonly atmosphere?: IEnvironmentalConditions['atmosphere'];
}

/**
 * Calculate heat generated from movement.
 *
 * MegaMek's base Entity movement heat is 0; Mek overrides that to engine
 * walk/run/jump heat (and `Mek#getJumpHeat` subtracts the Partial Wing
 * bonus). MekStation represents non-Mek motive systems through
 * `movementMode`, so only default/Mek-style movement generates this heat.
 */
export function calculateMovementHeat(
  movementType: MovementType,
  hexesMoved: number,
  options: IMovementHeatOptions = {},
): number {
  const { movementMode, movementHeatProfile } = options;
  const partialWingJumpBonus = partialWingJumpBonusInAtmosphere(
    options.partialWingJumpBonus,
    options.atmosphere,
  );

  if (movementHeatProfile === 'airmek') {
    const airMekHeat = calculateAirMekMovementHeat(movementType, hexesMoved);
    if (airMekHeat !== null) return airMekHeat;
  }

  if (
    isMekSwimMovementMode(movementMode) &&
    movementHeatProfile !== 'none' &&
    movementType !== MovementType.Stationary
  ) {
    return 1;
  }

  if (!heatProfileGeneratesMovementHeat(movementHeatProfile, movementMode)) {
    return 0;
  }

  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return WALK_HEAT;
    case MovementType.Run:
      return RUN_HEAT;
    case MovementType.Sprint:
      return SPRINT_HEAT;
    case MovementType.Evade:
      return RUN_HEAT + EVADE_HEAT_BONUS;
    case MovementType.Jump:
      return Math.max(hexesMoved - partialWingJumpBonus, JUMP_HEAT);
    default:
      return 0;
  }
}

/**
 * Target Movement Modifier for hexes entered this turn, as a number. The
 * bracket rule has one owner, `toHit/movementModifiers.ts#calculateTMM`
 * (MegaMek 48fcb2f64 `compute/Compute.java:3099-3146`: 0-2 +0, 3-4 +1,
 * 5-6 +2, 7-9 +3, 10-17 +4, 18-24 +5, 25+ +6, jumped +1).
 */
export function calculateTMM(
  movementType: MovementType,
  hexesMoved: number,
): number {
  return calculateTargetMovementModifier(movementType, hexesMoved).value;
}

/**
 * Calculate attacker movement modifier for to-hit rolls.
 */
export function calculateAttackerMovementModifier(
  movementType: MovementType,
): number {
  return attackerMovementDetail(movementType).value ?? 0;
}
