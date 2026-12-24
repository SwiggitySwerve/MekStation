import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { thrustAfterEngineHits } from '@/utils/gameplay/aerospace/state';
import { impMPLoss } from '@/utils/gameplay/damage/improvedMagneticPulse';

import { withWalkMP } from './movementCapability';

/**
 * What motive and engine damage leave of the movement of a vehicle or, for the
 * engine, of an aircraft (MegaMek
 * 48fcb2f64 Tank.java:387-397). Jump jets need the engine but not the motive
 * system (Tank.java:751-761). Only `resolveRuntimeMovementCapability` calls
 * this; it records what it took off, so doing it again changes nothing.
 */
export function withMotiveDamage(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const { combatState } = unit;
  if (combatState?.kind === 'aero') {
    if (capability.motiveDamageWalkMP !== undefined) return capability;
    const thrust = thrustAfterEngineHits(combatState.state, capability.walkMP);
    // On the ground it taxis at half its thrust and cannot run, and a
    // spheroid does not move (Aero.java:517, 1656-1665). A LandAirMech has
    // its own ground movement (runtimeCapability.ts).
    if (!isInFlight(unit) && capability.unitHeightProfile?.kind !== 'lam') {
      const walkMP = combatState.state.spheroid ? 0 : Math.floor(thrust / 2);
      return {
        ...capability,
        walkMP,
        runMP: walkMP,
        motiveDamageWalkMP: capability.walkMP - walkMP,
      };
    }
    if (!combatState.state.engineHits) return capability;
    return {
      ...withWalkMP(capability, thrust),
      motiveDamageWalkMP: capability.walkMP - thrust,
    };
  }
  if (combatState?.kind !== 'vehicle') return capability;
  const { engineHits, immobilized, penaltyMP } = combatState.state.motive;
  if (
    capability.motiveDamageWalkMP !== undefined ||
    !(immobilized || engineHits > 0 || penaltyMP > 0)
  ) {
    return capability;
  }
  const walkMP =
    immobilized || engineHits > 0
      ? 0
      : Math.max(0, capability.walkMP - penaltyMP);
  return {
    ...capability,
    walkMP,
    runMP: computeFlankMP(walkMP),
    jumpMP: engineHits > 0 ? 0 : capability.jumpMP,
    motiveDamageWalkMP: capability.walkMP - walkMP,
  };
}

/**
 * Improved Magnetic Pulse warheads take walking and jumping MP, and the run
 * that follows from the walk (MagneticPulseState.java:150-162). Records what it
 * took off, so doing it again changes nothing.
 */
export function withImpPulse(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const lost = impMPLoss(unit);
  if (!lost || capability.impPulseMP !== undefined) return capability;
  const walkMP = Math.max(0, capability.walkMP - lost);
  const runLost = computeFlankMP(capability.walkMP) - computeFlankMP(walkMP);
  return {
    ...capability,
    walkMP,
    runMP: Math.max(0, capability.runMP - runLost),
    jumpMP: Math.max(0, capability.jumpMP - lost),
    impPulseMP: lost,
  };
}
