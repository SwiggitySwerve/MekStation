/**
 * Combat-Related PSR Factories
 * Factory functions for PSRs triggered by physical attacks.
 */

import type { IPendingPSR, IPhysicalDisplacement } from '@/types/gameplay';

import {
  CHARGE_HIT_PSR_MODIFIER,
  DFA_HIT_ATTACKER_PSR_MODIFIER,
  DFA_TARGET_PSR_MODIFIER,
} from '../physicalAttacks/constants';
import { PSRTrigger } from './types';

/** A check whose trigger source is its reason code. */
function pendingPsr(
  entityId: string,
  trigger: PSRTrigger,
  reason: string,
  additionalModifier: number,
): IPendingPSR {
  return {
    entityId,
    reason,
    reasonCode: trigger,
    additionalModifier,
    triggerSource: trigger,
  };
}

/**
 * Create a pending PSR for being kicked.
 */
export function createKickedPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.Kicked, 'Kicked', 0);
}

/**
 * Create a pending PSR for being charged (target).
 */
export function createChargedPSR(entityId: string): IPendingPSR {
  return pendingPsr(
    entityId,
    PSRTrigger.Charged,
    'Charged',
    CHARGE_HIT_PSR_MODIFIER,
  );
}

/**
 * Create a pending PSR for being hit by DFA (target).
 */
export function createDFATargetPSR(entityId: string): IPendingPSR {
  return pendingPsr(
    entityId,
    PSRTrigger.DFATarget,
    'Hit by DFA',
    DFA_TARGET_PSR_MODIFIER,
  );
}

/**
 * Create a pending PSR for the attacker after executing a DFA.
 *
 * MegaMek queues this as `PilotingRollData(..., 4, "executed death from above")`.
 * The canonical reason bucket stays `DFATarget` for backward-compatible PSR
 * taxonomy, while the triggerSource distinguishes attacker-side DFA fallout.
 */
export function createDFAAttackerPSR(entityId: string): IPendingPSR {
  return {
    entityId,
    reason: 'Executed DFA',
    reasonCode: PSRTrigger.DFATarget,
    additionalModifier: DFA_HIT_ATTACKER_PSR_MODIFIER,
    triggerSource: 'dfa_attacker_hit',
  };
}

/**
 * Create a pending PSR for being pushed.
 */
export function createPushedPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.Pushed, 'Pushed', 0);
}

/**
 * Create a pending PSR for a unit forced along a domino displacement chain.
 *
 * MegaMek queues this as `PilotingRollData(..., 0, "domino effect")`.
 */
export function createDominoEffectPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.DominoEffect, 'Domino effect', 0);
}

/**
 * The check a unit owes for being pushed out of its hex: +2 when a falling
 * unit landed on it, 0 for a domino (MegaMek 48fcb2f64
 * TWGameManager.java:9514,9674). Undefined for the units the attack itself
 * moved, whose attack has its own check.
 */
export function createPushedAsidePSR(
  displacement: Pick<IPhysicalDisplacement, 'reason' | 'unitId'>,
): IPendingPSR | undefined {
  const { reason, unitId } = displacement;
  if (reason === 'domino') return createDominoEffectPSR(unitId);
  if (reason !== 'fallen_on') return undefined;
  return pendingPsr(unitId, PSRTrigger.FallenOn, 'Fallen on', 2);
}

/**
 * Create a pending PSR for attacker kick miss.
 */
export function createKickMissPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.KickMiss, 'Kick missed', 0);
}

/**
 * Legacy/local factory for attacker charge miss.
 *
 * Source-backed charge resolution moves the missed charger without queuing a
 * normal PSR; terrain displacement can still trigger its own PSRs separately.
 */
export function createChargeMissPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.ChargeMiss, 'Charge missed', 0);
}

/**
 * Create a pending PSR for attacker DFA miss (with +4 modifier).
 */
export function createDFAMissPSR(entityId: string): IPendingPSR {
  return pendingPsr(entityId, PSRTrigger.DFAMiss, 'DFA missed', 4);
}
