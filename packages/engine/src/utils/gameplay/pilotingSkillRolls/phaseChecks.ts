/**
 * Phase Check Functions
 * Functions for checking PSR triggers and managing phase-related PSR logic.
 */

import type {
  IComponentDamageState,
  IUnitGameState,
  IPendingPSR,
} from '@/types/gameplay';

import { hasDualCockpitPilot } from '../crewSeats';
import { createDamagePSR } from './damageFactories';

/**
 * MegaMek 48fcb2f64 `TWGameManager.checkForPSRFromDamage`
 * (TWGameManager.java:17851-17854): 20 damage in a phase, or 30 for a dual
 * cockpit Mek with an active dedicated pilot.
 */
const PHASE_DAMAGE_PSR_THRESHOLD = 20;
const DUAL_COCKPIT_PHASE_DAMAGE_PSR_THRESHOLD = 30;

/**
 * Check if a unit has accumulated 20+ damage this phase (30+ for a dual
 * cockpit with a dedicated pilot). The threshold only; whether the unit can
 * fall is the caller's gate.
 *
 * Should be called at the end of each damage-taking phase.
 */
export function checkPhaseDamagePSR(
  unitState: IUnitGameState,
): IPendingPSR | null {
  const damageThisPhase = unitState.damageThisPhase ?? 0;
  const threshold = hasDualCockpitPilot(unitState)
    ? DUAL_COCKPIT_PHASE_DAMAGE_PSR_THRESHOLD
    : PHASE_DAMAGE_PSR_THRESHOLD;
  if (damageThisPhase >= threshold) {
    return createDamagePSR(unitState.id);
  }
  return null;
}

/**
 * Check if a gyro is destroyed (2 hits for standard gyro).
 * A destroyed gyro means automatic fall — no PSR possible.
 */
export function isGyroDestroyed(
  componentDamage: IComponentDamageState,
): boolean {
  return componentDamage.gyroHits >= 2;
}
