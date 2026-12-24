/**
 * Whether a knocked-out pilot comes to at the end of the turn, for a player's
 * battle and the simulator (MegaMek 48fcb2f64a1b, TWGameManager.java:19171-19222).
 */
import type {
  IGameEvent,
  IGameSession,
  IPilotHitPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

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
): boolean {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = itemAt(events, i);
    if (event.turn !== turn) break;
    if (event.type !== GameEventType.PilotHit) continue;
    const hit = event.payload as IPilotHitPayload;
    if (
      hit.unitId === unitId &&
      hit.consciousnessCheckRequired &&
      hit.consciousnessCheckPassed === false
    ) {
      return true;
    }
  }
  return false;
}

/** The pilot's roll this turn; undefined when there is none to make. */
export function rollPilotWakeUp(
  unit: IUnitGameState,
  events: readonly IGameEvent[],
  turn: number,
  d6Roller: D6Roller,
) {
  if (
    unit.pilotConscious ||
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    CREWS_WITHOUT_ROLL.includes(unit.combatState?.kind) ||
    knockedOutThisTurn(events, unit.id, turn)
  ) {
    return undefined;
  }
  const check = resolvePilotWakeUpCheck(
    unit.pilotWounds,
    unit.pilotConscious,
    unit.abilities ?? [],
    d6Roller,
  );
  if (!check.wakeUpRoll || check.wakeUpTarget === undefined) return undefined;
  return {
    unitId: unit.id,
    targetNumber: check.wakeUpTarget,
    roll: check.wakeUpRoll.total,
    awake: check.conscious === true,
  };
}

export function rollSessionPilotWakeUps(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  const { turn, phase, units } = session.currentState;
  return Object.values(units).reduce((next, unit) => {
    const roll = rollPilotWakeUp(unit, next.events, turn, d6Roller);
    if (!roll) return next;
    return appendEvent(
      next,
      createPilotWakeUpRolledEvent({
        gameId: next.id,
        sequence: next.events.length,
        turn,
        phase,
        ...roll,
      }),
    );
  }, session);
}
