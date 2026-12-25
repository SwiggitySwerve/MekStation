/**
 * Damage-Related PSR Factories
 * Factory functions for PSRs triggered by damage events.
 */

import type { IPendingPSR } from '@/types/gameplay';

import { PSRTrigger } from './types';

/**
 * Create a pending PSR for 20+ damage in a single phase.
 */
export function createDamagePSR(entityId: string): IPendingPSR {
  return {
    entityId,
    reason: '20+ damage this phase',
    reasonCode: PSRTrigger.PhaseDamage20Plus,
    // Whatever the damage: MegaMek 48fcb2f64 TWGameManager.java:17885.
    additionalModifier: 1,
    triggerSource: PSRTrigger.PhaseDamage20Plus,
  };
}
