/**
 * A glider ProtoMech in the air comes down at the end of a phase when it can
 * run fewer than 4 MP or its pilot is out (MegaMek 48fcb2f64
 * TWGameManager.java:18347-18357, 19091-19096). MegaMek names a landing roll
 * there too, but a failed one does nothing: `landGliderPM` (:22855) waits for a
 * result below 0, and `doSkillCheckWhileMoving` (:9355-9405) returns 0 or more.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';

import { createRuntimeMovementStateChangedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { resolveRuntimeMovementCapability } from '../movement/runtimeCapability';
import { getUnitOperability } from '../unitOperability';

const MINIMUM_RUN_MP = 4;

function mustLand(
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
): boolean {
  if (!getUnitOperability(unit).onField || unit.combatState?.kind !== 'proto')
    return false;
  const { chassisType, altitude = 0 } = unit.combatState.state;
  if (chassisType !== ProtoChassis.GLIDER || altitude <= 0) return false;
  if (!unit.pilotConscious) return true;
  const now = resolveRuntimeMovementCapability(unit, capability);
  return now !== undefined && now.runMP < MINIMUM_RUN_MP;
}

export function landGliders<Log extends ICombatLog>(
  session: Log,
  movementByUnit: ReadonlyMap<string, IMovementCapability>,
): Log {
  let current = session;
  for (const unit of Object.values(session.currentState.units)) {
    if (!mustLand(unit, movementByUnit.get(unit.id))) continue;
    const { turn, phase } = current.currentState;
    current = appendEvent(current, {
      ...createRuntimeMovementStateChangedEvent(
        current.id,
        current.events.length,
        turn,
        unit.id,
        { source: 'automatic_wige_landing', protoAltitude: 0 },
      ),
      phase,
    });
  }
  return current;
}
