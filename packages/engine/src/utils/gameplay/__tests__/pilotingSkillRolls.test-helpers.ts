import type {
  IComponentDamageState,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';

import { makeComponentDamage } from '../movement/__tests__/reachable.test-helpers';
import { createDamagePSR } from '../pilotingSkillRolls';

export type { IComponentDamageState, IPendingPSR, IUnitGameState };

export { ActuatorType } from '@/types/construction/MechConfigurationSystem';
export { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
export {
  PSRTrigger,
  calculatePSRModifiers,
  checkPhaseDamagePSR,
  createChargeMissPSR,
  createChargedPSR,
  createDFAAttackerPSR,
  createDFAMissPSR,
  createDFATargetPSR,
  createDamagePSR,
  createEnteringWaterPSR,
  createFlankingAndTurningPSR,
  createIcePSR,
  createKickMissPSR,
  createKickedPSR,
  createMASCFailurePSR,
  createPushedPSR,
  createRubblePSR,
  createRunningDamagedGyroPSR,
  createRunningDamagedHipPSR,
  createShutdownPSR,
  createSkiddingPSR,
  createStandingUpPSR,
  createSuperchargerFailurePSR,
  createSwampBogDownPSR,
  getMASCOrSuperchargerFailureTargetNumber,
  resolveAllPSRs,
  resolvePSR,
} from '../pilotingSkillRolls';
export { UNIT_QUIRK_IDS } from '../quirkModifiers';
export { makeDiceSequence } from './cyclicDice.test-helpers';

export const DEFAULT_COMP_DAMAGE: IComponentDamageState = makeComponentDamage();

/**
 * The roll after 20 damage without the 1 it adds itself: a roll no other
 * modifier belongs to, so a test sees only the modifier it names.
 */
export function createPlainPSR(entityId: string): IPendingPSR {
  return { ...createDamagePSR(entityId), additionalModifier: 0 };
}
