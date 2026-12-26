/**
 * Whether a knocked-out pilot comes to at the end of the turn, for a player's
 * battle and the simulator (MegaMek 48fcb2f64a1b, TWGameManager.java:19171-19222).
 */
import type {
  IConsciousnessRolledPayload,
  IGameEvent,
  IGameSession,
  IPilotHitPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { MechCrewRole } from '@/types/pilot/MechCrewType';

import { GameEventType } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { crewRoster, extraHitsOf } from './crewSeats';
import { resolvePilotWakeUpCheck } from './damage/pilot';
import { createPilotWakeUpRolledEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';

/** The crews of vehicles and infantry have no such roll. */
const CREWS_WITHOUT_ROLL: readonly (string | undefined)[] = [
  'vehicle',
  'platoon',
  'squad',
];

function knockedOutThisTurn(
  events: readonly IGameEvent[],
  unitId: string,
  turn: number,
  role?: MechCrewRole,
): boolean {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = itemAt(events, i);
    if (event.turn !== turn) break;
    if (event.type === GameEventType.ConsciousnessRolled) {
      const rolled = event.payload as IConsciousnessRolledPayload;
      if (rolled.unitId === unitId && !rolled.awake && rolled.crewRole === role)
        return true;
    }
    if (event.type !== GameEventType.PilotHit) continue;
    const hit = event.payload as IPilotHitPayload;
    if (
      hit.unitId === unitId &&
      (role === undefined
        ? hit.consciousnessCheckRequired &&
          hit.consciousnessCheckPassed === false
        : hit.knockedOutRoles?.includes(role))
    ) {
      return true;
    }
  }
  return false;
}

/** The pilot's roll this turn, or one for each crew member who is out. */
export function rollPilotWakeUps(
  unit: IUnitGameState,
  events: readonly IGameEvent[],
  turn: number,
  d6Roller: D6Roller,
) {
  if (
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    CREWS_WITHOUT_ROLL.includes(unit.combatState?.kind)
  ) {
    return [];
  }
  const out = unit.crewType
    ? crewRoster(unit).flatMap(({ role, status }) =>
        status === 'unconscious' ? [role] : [],
      )
    : unit.pilotConscious
      ? []
      : [undefined];
  return out.flatMap((role) =>
    knockedOutThisTurn(events, unit.id, turn, role)
      ? []
      : rollOne(unit, role, d6Roller),
  );
}

function rollOne(
  unit: IUnitGameState,
  role: MechCrewRole | undefined,
  d6Roller: D6Roller,
) {
  const check = resolvePilotWakeUpCheck(
    // Each by their own hits (TWGameManager.java:19186-19206).
    unit.pilotWounds + extraHitsOf(unit, role),
    false,
    unit.abilities ?? [],
    d6Roller,
  );
  if (!check.wakeUpRoll || check.wakeUpTarget === undefined) return [];
  return [
    {
      unitId: unit.id,
      targetNumber: check.wakeUpTarget,
      roll: check.wakeUpRoll.total,
      awake: check.conscious === true,
      ...(role && { crewRole: role }),
    },
  ];
}

export function rollSessionPilotWakeUps(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  const { turn, phase, units } = session.currentState;
  return Object.values(units).reduce(
    (log, unit) =>
      rollPilotWakeUps(unit, log.events, turn, d6Roller).reduce(
        (next, roll) =>
          appendEvent(
            next,
            createPilotWakeUpRolledEvent({
              gameId: next.id,
              sequence: next.events.length,
              turn,
              phase,
              ...roll,
            }),
          ),
        log,
      ),
    session,
  );
}
