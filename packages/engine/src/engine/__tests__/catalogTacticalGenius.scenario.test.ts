/** Tactical Genius in a player's battle: a side that has it and lost the
 * initiative roll rolls its own dice again, once a turn (MegaMek 48fcb2f64a1b
 * Game.java:813, TurnOrdered.java:498-547). */
import type { IInitiativeRolledPayload } from '@/types/gameplay';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const GENIUS = { abilities: ['tactical_genius'] };

/** The next initiative roll of a battle whose dice come out as `dice`. */
function roll(
  pilots: Parameters<typeof catalogBattle>[4],
  dice: readonly number[],
): IInitiativeRolledPayload {
  const { session, load } = catalogBattle(ATLAS, 3, ATLAS, [], pilots);
  const state = () => session.getSession().currentState;
  do session.advancePhase();
  while (state().phase !== GamePhase.Initiative);
  // One value is one die; after them every die is a 3.
  load(dice);
  session.advancePhase();
  const { id, events } = session.getSession();
  expect(hydrateGameSessionFromEvents(id, events).currentState).toEqual(
    state(),
  );
  return events.findLast((e) => e.type === GameEventType.InitiativeRolled)!
    .payload as IInitiativeRolledPayload;
}

it('rolls the losing side again, and only its dice', () => {
  // Player 2, opponent 7; the player rolls 12.
  const rolled = roll({ attackerPilot: GENIUS }, [1, 1, 4, 3, 6, 6]);
  expect(rolled).toMatchObject({
    tacticalGeniusRerollSide: GameSide.Player,
    playerOriginalRoll: 2,
    opponentOriginalRoll: 7,
    playerRoll: 12,
    opponentRoll: 7,
    winner: GameSide.Player,
  });
  expect(rolled).not.toHaveProperty('tacticalGeniusSecondRerollSide');
});

it('keeps the new roll when it is worse', () => {
  expect(roll({ targetPilot: GENIUS }, [6, 5, 4, 3, 1, 1])).toMatchObject({
    tacticalGeniusRerollSide: GameSide.Opponent,
    opponentOriginalRoll: 7,
    playerRoll: 11,
    opponentRoll: 2,
    winner: GameSide.Player,
  });
});

it('leaves the roll alone when only the winner has it', () => {
  const rolled = roll({ targetPilot: GENIUS }, [1, 1, 4, 3, 6, 6]);
  expect(rolled).toMatchObject({ playerRoll: 2, opponentRoll: 7 });
  expect(rolled).not.toHaveProperty('tacticalGeniusRerollSide');
});

it('lets the other side answer once when it then loses', () => {
  // Player 2, opponent 7; the player rolls 8, the opponent 3. The player
  // does not get a third roll.
  expect(
    roll(
      { attackerPilot: GENIUS, targetPilot: GENIUS },
      [1, 1, 4, 3, 4, 4, 2, 1, 6, 6],
    ),
  ).toMatchObject({
    tacticalGeniusRerollSide: GameSide.Player,
    tacticalGeniusSecondRerollSide: GameSide.Opponent,
    playerRoll: 8,
    opponentRoll: 3,
    winner: GameSide.Player,
  });
});

it('breaks a tie before and after the reroll with both sides rolling', () => {
  // 7 and 7 tie; 2 and 7 follow; the player rolls 7 again and ties; then 9
  // and 4.
  expect(
    roll({ attackerPilot: GENIUS }, [4, 3, 4, 3, 1, 1, 4, 3, 4, 3, 5, 4, 2, 2]),
  ).toMatchObject({
    playerOriginalRoll: 2,
    opponentOriginalRoll: 7,
    playerRoll: 9,
    opponentRoll: 4,
    winner: GameSide.Player,
  });
});
