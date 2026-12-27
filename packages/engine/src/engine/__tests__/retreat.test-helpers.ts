/** Withdrawing units, and what the computer orders around them. */
import { GameSide, type GameEventType } from '@/types/gameplay';
import { createRetreatTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import type { ICatalogBattle } from './catalogBattle';

import { recordEvent } from './recordEvent';

/** A ring round the battle that nobody climbs. */
export const CLIFFS = hexesInRange({ q: 0, r: 0 }, 15)
  .filter((hex) => hexDistance({ q: 0, r: 0 }, hex) === 15)
  .map((hex) => ({ ...hex, level: 9 }));

/** The unit has begun to withdraw to the north edge. */
export function leave({ session }: ICatalogBattle, unitId: string): void {
  recordEvent(session, ({ id, currentState }, sequence) =>
    createRetreatTriggeredEvent(
      id,
      sequence,
      currentState.turn,
      currentState.phase,
      unitId,
      'north',
      'crippled',
    ),
  );
}

/** The computer's orders of this kind for the attacker. */
export const ordersOf = ({ session }: ICatalogBattle, type: GameEventType) =>
  session
    .getSession()
    .events.filter(
      (event) => event.type === type && event.actorId === 'attacker',
    );

/** Both sides' orders for the phase; the unit's turn may come second. */
export function play({ session }: ICatalogBattle): void {
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.runAITurn(GameSide.Player);
}
