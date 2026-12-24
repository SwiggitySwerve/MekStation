import type { IUnitGameState } from '@/types/gameplay';

import { groundedDropshipTarget } from './aerospace/groundedDropshipTarget';
import { swarmHostId } from './battlearmor/swarm';
import { isRepresentedAerospaceAirborne } from './combatAirborne';
import { isDropShipUnit } from './lineOfSight.terrain';
import { isSupportedProtoMechDamageState } from './protomech/structure';

/**
 * Validate native damage inputs before a shot can spend ammunition or dice.
 * Reading a historical event log never requires a playable target.
 */
export function nativeDamageTargetBlockedReason(
  unit: IUnitGameState | undefined,
): string | undefined {
  if (!unit) return undefined;
  // ComputeToHitIsImpossible.java:489.
  if (swarmHostId(unit) !== undefined) {
    return 'A swarming squad cannot be targeted';
  }
  const combat = unit.combatState;
  if (
    combat?.kind === 'proto' &&
    !isSupportedProtoMechDamageState(combat.state)
  ) {
    return 'ProtoMech damage locations are incomplete or inconsistent';
  }
  if (
    isDropShipUnit(unit) &&
    !isRepresentedAerospaceAirborne(unit) &&
    !groundedDropshipTarget(unit)
  ) {
    return 'Grounded DropShip requires a known hull shape and native side armor';
  }
  return undefined;
}
