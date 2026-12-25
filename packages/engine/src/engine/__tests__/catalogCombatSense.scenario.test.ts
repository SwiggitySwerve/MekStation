/** Combat Sense and Combat Paralysis in a player's battle: the side whose
 * commander has one rolls three dice for initiative and keeps the best or the
 * worst two (MegaMek 48fcb2f64a1b Game.java:844-890, InitiativeRoll.java:153). */
import type { IInitiativeRolledPayload } from '@/types/gameplay';

import { ForcePosition } from '@/types/force';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** What a pilot with these abilities brings from this place in the force. */
const pilot = (position: ForcePosition, ...abilities: string[]) =>
  projectAssignedPilotAbilities(
    { abilities: abilities.map((abilityId) => ({ abilityId })) } as never,
    undefined,
    position,
  );
const SENSE = 'atow_combat_sense';
const PARALYSIS = 'atow_combat_paralysis';

/** Both sides' next initiative rolls when the dice come out as `dice`. */
function roll(
  pilots: Parameters<typeof catalogBattle>[4],
  dice: readonly number[],
) {
  const { session, load } = catalogBattle(ATLAS, 3, ATLAS, [], pilots);
  const state = () => session.getSession().currentState;
  do session.advancePhase();
  while (state().phase !== GamePhase.Initiative);
  load(dice);
  session.advancePhase();
  const { id, events } = session.getSession();
  expect(hydrateGameSessionFromEvents(id, events).currentState).toEqual(
    state(),
  );
  const { playerRoll, opponentRoll } = events.findLast(
    (event) => event.type === GameEventType.InitiativeRolled,
  )!.payload as IInitiativeRolledPayload;
  return [playerRoll, opponentRoll];
}

it.each([
  ['Combat Sense', [SENSE], [11, 3]],
  ['Combat Paralysis', [PARALYSIS], [7, 3]],
  ['both, where Combat Sense wins', [PARALYSIS, SENSE], [11, 3]],
])('rolls three dice for a leader with %s', (_, abilities, rolls) => {
  const attackerPilot = pilot(ForcePosition.Lead, ...abilities);
  expect(roll({ attackerPilot }, [5, 2, 6, 1, 2])).toEqual(rolls);
});

it('works for the other side too', () => {
  const targetPilot = pilot(ForcePosition.Lead, SENSE);
  expect(roll({ targetPilot }, [1, 2, 4, 1, 4])).toEqual([3, 8]);
});

it('rolls two dice when the pilot does not lead the force', () => {
  const attackerPilot = pilot(ForcePosition.Member, SENSE);
  expect(attackerPilot).toEqual({ abilities: [SENSE] });
  expect(roll({ attackerPilot }, [5, 2, 6, 6])).toEqual([7, 12]);
});

it('keeps three dice when a tie is rolled again', () => {
  const attackerPilot = pilot(ForcePosition.Lead, SENSE);
  expect(roll({ attackerPilot }, [1, 3, 4, 3, 4, 1, 6, 6, 2, 2])).toEqual([
    12, 4,
  ]);
});

it('marks nobody without one of the two abilities', () => {
  expect(pilot(ForcePosition.Lead, 'tactical_genius')).toEqual({
    abilities: ['tactical_genius'],
  });
});
