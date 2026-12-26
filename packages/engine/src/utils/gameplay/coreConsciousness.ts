/**
 * The Core rule for a wounded pilot: one roll to stay conscious at the end of
 * the phase, against all wounds, instead of one roll for each wound (MegaMek
 * 48fcb2f64 CoreRulesPilot.java:138-180, paid by `resolveCrewConsciousness`,
 * TWGameManager.java:239-257). Two points of it:
 *
 * - A wound in the movement phase is rolled for at once, still with a single
 *   roll against all wounds (CoreRulesPilot.java:141, 155-157).
 * - The heat phase pays nothing. Heat, falls and suffocation at the end of a
 *   turn share one roll in the End phase, after the pilots who were out have
 *   rolled to wake up (TWPhaseEndManager.java:210, 241, 306, 335).
 *
 * A roll is owed while the log has a wound that made no roll and none has been
 * made since, so a reload or a rewind needs nothing more.
 */
import type {
  IConsciousnessRolledPayload,
  ICombatLog,
  IGameEvent,
  IPilotHitPayload,
  IPilotWakeUpRolledPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { MechCrewRole } from '@/types/pilot/MechCrewType';

import { GameEventType } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { crewRoster } from './crewSeats';
import { resolvePilotConsciousnessCheck } from './damage/pilot';
import { createConsciousnessRolledEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';

/**
 * Whether a wound of this turn still waits for its roll. A crew member who came
 * to since then was out when it fell and owes nothing: `woken` holds their
 * seats, or `undefined` for a lone pilot.
 */
function owedSince(
  events: readonly IGameEvent[],
  unitId: string,
  turn: number,
): { readonly woken: ReadonlySet<MechCrewRole | undefined> } | undefined {
  const woken = new Set<MechCrewRole | undefined>();
  for (let i = events.length - 1; i >= 0; i--) {
    const { payload, turn: at, type } = itemAt(events, i);
    if (at !== turn) return undefined;
    if ((payload as { readonly unitId?: string }).unitId !== unitId) continue;
    if (type === GameEventType.ConsciousnessRolled) return undefined;
    if (type === GameEventType.PilotWakeUpRolled) {
      const { awake, crewRole } = payload as IPilotWakeUpRolledPayload;
      if (awake) woken.add(crewRole);
    } else if (
      type === GameEventType.PilotHit &&
      !(payload as IPilotHitPayload).consciousnessCheckRequired
    ) {
      return { woken };
    }
  }
  return undefined;
}

/**
 * The rolls this unit's crew owes, one for each member awake. A pilot who died
 * or left owes nothing (CoreRulesPilot.java:167).
 */
function owedRolls(
  unit: IUnitGameState,
  events: readonly IGameEvent[],
  turn: number,
  d6Roller: D6Roller,
): readonly IConsciousnessRolledPayload[] {
  if (
    !unit.coreConsciousness ||
    !unit.pilotConscious ||
    unit.destroyed ||
    unit.hasEjected ||
    unit.hasRetreated
  )
    return [];
  const owed = owedSince(events, unit.id, turn);
  if (!owed) return [];
  const seats = unit.crewType
    ? crewRoster(unit).filter(({ status }) => status === 'active')
    : [{ role: undefined, extraHits: undefined }];
  let { edgePointsRemaining } = unit;
  return seats.flatMap(({ role, extraHits = 0 }) => {
    if (owed.woken.has(role)) return [];
    const check = resolvePilotConsciousnessCheck(
      unit.pilotWounds + extraHits,
      1,
      unit.abilities ?? [],
      d6Roller,
      unit.pilotToughness,
      { edgePointsRemaining, turn, unitId: unit.id },
    );
    if (!check.consciousnessRoll || check.consciousnessTarget === undefined)
      return [];
    edgePointsRemaining = check.edgePointsRemaining ?? edgePointsRemaining;
    return [
      {
        unitId: unit.id,
        targetNumber: check.consciousnessTarget,
        roll: check.consciousnessRoll.total,
        awake: check.conscious === true,
        ...(role && { crewRole: role }),
        ...(check.supersededConsciousnessRoll && {
          edgeSupersededRoll: check.supersededConsciousnessRoll.total,
          edgeTrigger: check.edgeTrigger,
          edgePointsRemaining: check.edgePointsRemaining,
        }),
      },
    ];
  });
}

/** Everyone wounded in the phase that ends makes the roll they owe. */
export function rollOwedConsciousness<Log extends ICombatLog>(
  session: Log,
  d6Roller: D6Roller,
): Log {
  const { turn, phase, units } = session.currentState;
  return Object.values(units).reduce(
    (log, unit) =>
      owedRolls(unit, session.events, turn, d6Roller).reduce(
        (next, roll) =>
          appendEvent(
            next,
            createConsciousnessRolledEvent({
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
