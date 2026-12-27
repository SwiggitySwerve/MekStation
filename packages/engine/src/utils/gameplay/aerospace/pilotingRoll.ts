/** A piloting roll an aircraft makes for its order, on the record at once. */
import type { IUnitGameState, PSRTrigger } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { roll2d6, type D6Roller } from '../diceTypes';
import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';

/**
 * The log with the roll, whether it passed, and by how much it missed (0 or
 * less when the dice made it).
 */
export function appendPilotingRoll<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  check: {
    readonly reasonCode: PSRTrigger;
    readonly reason: string;
    readonly targetNumber: number;
  },
  d6Roller: D6Roller,
  {
    unitId = unit.id,
    eligible = true,
  }: {
    /** The id the roll is logged under. */
    readonly unitId?: string;
    /** A roll its maker cannot pass fails whatever the dice show. */
    readonly eligible?: boolean;
  } = {},
): {
  readonly log: Log;
  readonly margin: number;
  readonly passed: boolean;
} {
  const { phase, turn } = log.currentState;
  const { total } = roll2d6(d6Roller);
  const passed = eligible && total >= check.targetNumber;
  return {
    log: appendEvent(
      log,
      createPSRResolvedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn,
        phase,
        unitId,
        ...check,
        roll: total,
        modifiers: check.targetNumber - (unit.piloting ?? 5),
        passed,
      }),
    ),
    margin: check.targetNumber - total,
    passed,
  };
}
