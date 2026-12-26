/** A piloting roll an aircraft makes for its order, on the record at once. */
import type { IUnitGameState, PSRTrigger } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { roll2d6, type D6Roller } from '../diceTypes';
import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';

/** The log with the roll, and by how much it missed; 0 or less when it passed. */
export function appendPilotingRoll<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  check: {
    readonly reasonCode: PSRTrigger;
    readonly reason: string;
    readonly targetNumber: number;
  },
  d6Roller: D6Roller,
): { readonly log: Log; readonly margin: number } {
  const { phase, turn } = log.currentState;
  const { total } = roll2d6(d6Roller);
  return {
    log: appendEvent(
      log,
      createPSRResolvedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn,
        phase,
        unitId: unit.id,
        ...check,
        roll: total,
        modifiers: check.targetNumber - (unit.piloting ?? 5),
        passed: total >= check.targetNumber,
      }),
    ),
    margin: check.targetNumber - total,
  };
}
