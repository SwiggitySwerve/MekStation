import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import { thrustAfterEngineHits } from '@/utils/gameplay/aerospace/state';

import { withWalkMP } from './movementCapability';

/**
 * What motive and engine damage leave of the movement of a vehicle or, for the
 * engine, of an aircraft (MegaMek
 * 48fcb2f64 Tank.java:387-397). Jump jets need the engine but not the motive
 * system (Tank.java:751-761). Only `resolveRuntimeMovementCapability` calls
 * this; it records what it took off, so doing it again changes nothing.
 */
export function withMotiveDamage(
  { combatState }: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (combatState?.kind === 'aero') {
    if (
      capability.motiveDamageWalkMP !== undefined ||
      !combatState.state.engineHits
    ) {
      return capability;
    }
    const thrust = thrustAfterEngineHits(combatState.state, capability.walkMP);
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
