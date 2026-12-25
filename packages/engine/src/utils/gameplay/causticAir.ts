import type { IGameSession, IPilotHitPayload } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { applyPilotDamage, PILOT_DEATH_WOUND_THRESHOLD } from './damage';
import { createPilotHitEvent } from './gameEvents';
import {
  appendUnitDestroyedEvent,
  buildDamageStateWithoutCriticals,
} from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';

/**
 * Caustic air burns the pilot once more when a hit on a 'Mech's head or on an
 * aircraft's crew wounds them (`resolveExtraCockpitCrewHit`,
 * TaintedAtmosphereHandler.java:397; TWDamageManager.java:1239,
 * TWGameManager.java:21514).
 */
export function burnedAgain(
  session: IGameSession,
  { unitId, source }: IPilotHitPayload,
  d6Roller: D6Roller,
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (
    !unit?.airConditions?.taint ||
    unit.airConditions.taintKind !== 'caustic' ||
    unit.destroyed ||
    unit.hasEjected ||
    unit.pilotWounds >= PILOT_DEATH_WOUND_THRESHOLD ||
    source !== (unit.combatState ? 'crew_critical' : 'head_hit')
  )
    return session;
  const { turn, phase } = session.currentState;
  const { result } = applyPilotDamage(
    { ...buildDamageStateWithoutCriticals(unit, phase), turn },
    1,
    'head_hit',
    d6Roller,
  );
  const next = appendEvent(
    session,
    createPilotHitEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId,
      wounds: 1,
      totalWounds: result.totalWounds,
      source: 'caustic_air',
      consciousnessCheckRequired: result.consciousnessCheckRequired,
      consciousnessCheckPassed: result.conscious,
      edge: {
        knockedOutRoles: result.knockedOutRoles,
        edgeReroll: result.edgeReroll,
        edgeSuperseded: result.edgeSuperseded,
        edgeTrigger: result.edgeTrigger,
        edgePointsRemaining: result.edgePointsRemaining,
      },
    }),
  );
  return result.dead
    ? appendUnitDestroyedEvent(next, {
        turn,
        phase,
        unitId,
        cause: 'pilot_death',
      })
    : next;
}
