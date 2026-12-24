import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { partialWingJumpBonus } from '@/utils/construction/protomech/partialWing';

import { protoCriticals } from '../protomech/criticalHits';
import { withWalkMP } from './movementCapability';

/** One critical costs 1 MP, two leave half, three leave none. */
function mpAfterCriticals(mp: number, criticals: number): number {
  if (criticals >= 3) return 0;
  return Math.max(0, criticals === 2 ? Math.floor(mp / 2) : mp - criticals);
}

/**
 * What criticals leave of a ProtoMech's movement (MegaMek 48fcb2f64
 * ProtoMek.java:260-302, 454-497). Leg criticals slow its walk and torso
 * criticals its jump; a glider flies on its torso, and each hit on its wings
 * costs it 1 MP. A partial wing then lengthens the jump by what the air
 * allows. Without legs it cannot jump (MoveStep.java:2276-2286). Only `resolveRuntimeMovementCapability`
 * calls this; it records what it took off, so doing it again changes nothing.
 */
export function withProtoMechDamage(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (
    unit.combatState?.kind !== 'proto' ||
    capability.protoMechWalkMPLost !== undefined
  )
    return capability;
  const { chassisType, hasPartialWing, wingHits = 0 } = unit.combatState.state;
  const torso = protoCriticals(unit, ProtoLocation.TORSO);
  const legs = protoCriticals(unit, ProtoLocation.LEGS);
  const walkMP =
    chassisType === ProtoChassis.GLIDER
      ? Math.max(0, mpAfterCriticals(capability.walkMP, torso) - wingHits)
      : mpAfterCriticals(capability.walkMP, legs);
  const jumpMP =
    legs >= 3
      ? 0
      : mpAfterCriticals(capability.jumpMP, torso) +
        partialWingJumpBonus(capability.atmosphere ?? 'standard', {
          wingWorking: hasPartialWing === true,
          ignoreWeather: false,
        });
  return {
    ...withWalkMP(capability, walkMP),
    jumpMP,
    protoMechWalkMPLost: capability.walkMP - walkMP,
  };
}
