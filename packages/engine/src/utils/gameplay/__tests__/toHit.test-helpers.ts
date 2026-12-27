import type {
  IActuatorDamage,
  IAttackerState,
  IIndirectFire,
  ISecondaryTarget,
  ITargetState,
  IToHitModifierDetail,
} from '@/types/gameplay';

import { MovementType, RangeBracket } from '@/types/gameplay';

import {
  aggregateModifiers,
  calculateActuatorDamageModifier,
  calculateAttackerMovementModifier,
  calculateAttackerProneModifier,
  calculateCalledShotModifier,
  calculateHeatModifier,
  calculateHullDownModifier,
  calculateImmobileModifier,
  calculateIndirectFireModifier,
  calculateMinimumRangeModifier,
  calculatePartialCoverModifier,
  calculatePilotWoundModifier,
  calculateProneModifier,
  calculateSecondaryTargetModifier,
  calculateSensorDamageModifier,
  calculateSpottingAttackerModifier,
  calculateTMM,
  calculateTargetEvasionModifier,
  calculateTargetSprintedModifier,
  calculateTargetingComputerModifier,
  calculateToHit,
  createBaseModifier,
  getProbability,
  getRangeBracket,
  getRangeModifierForBracket,
} from '../toHit';

export type {
  IActuatorDamage,
  IIndirectFire,
  ISecondaryTarget,
  IToHitModifierDetail,
};

export {
  MovementType,
  RangeBracket,
  aggregateModifiers,
  calculateActuatorDamageModifier,
  calculateAttackerMovementModifier,
  calculateAttackerProneModifier,
  calculateCalledShotModifier,
  calculateHeatModifier,
  calculateHullDownModifier,
  calculateImmobileModifier,
  calculateIndirectFireModifier,
  calculateMinimumRangeModifier,
  calculatePartialCoverModifier,
  calculatePilotWoundModifier,
  calculateProneModifier,
  calculateSecondaryTargetModifier,
  calculateSensorDamageModifier,
  calculateSpottingAttackerModifier,
  calculateTMM,
  calculateTargetEvasionModifier,
  calculateTargetSprintedModifier,
  calculateTargetingComputerModifier,
  calculateToHit,
  createBaseModifier,
  getProbability,
  getRangeBracket,
  getRangeModifierForBracket,
};

export function createTestAttackerState(
  overrides: Partial<IAttackerState> = {},
): IAttackerState {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
    ...overrides,
  };
}

export function createTestTargetState(
  overrides: Partial<ITargetState> = {},
): ITargetState {
  return {
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    prone: false,
    immobile: false,
    partialCover: false,
    ...overrides,
  };
}
