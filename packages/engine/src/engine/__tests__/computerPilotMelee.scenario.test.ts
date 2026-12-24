/**
 * A computer pilot with Zweihander swings with both hands when that hits
 * hardest.
 */
import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const HATCHETMAN = 'battlemechs/3-succession-wars/standard/Hatchetman HCT-3F';

/** Side by side in the physical phase, nobody having fired. */
function melee(abilities: readonly string[]) {
  const { session } = catalogBattle(ATLAS, 1, HATCHETMAN, [], {
    abilities: { target: abilities },
  });
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack)
    session.advancePhase();
  return session;
}

const PATHS: Record<
  string,
  (session: ReturnType<typeof melee>) => readonly IGameEvent[]
> = {
  'a live battle': (session) => {
    session.runAITurn(GameSide.Opponent);
    return session.getSession().events;
  },
  'the simulator': (session) => {
    const events: IGameEvent[] = [];
    runPhysicalAttackForUnit({
      currentState: session.getSession().currentState,
      unitId: 'target',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: 'melee',
      random: new SeededRandom(1),
      d6Roller: () => 6,
      grid: session.getGrid(),
    });
    return events;
  },
};

const declared = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    .map(({ payload }) => payload as IPhysicalAttackDeclaredPayload)
    .find(({ attackerId }) => attackerId === 'target');

describe.each(Object.entries(PATHS))('in %s', (_, play) => {
  it('a Zweihander pilot swings a hatchet with both hands', () => {
    expect(declared(play(melee(['zweihander'])))).toMatchObject({
      attackType: 'hatchet',
      twoHandedZweihander: true,
    });
  });

  it('any other pilot swings with one', () => {
    const attack = declared(play(melee([])));
    expect(attack).toBeDefined();
    expect(attack?.twoHandedZweihander).toBeUndefined();
  });
});
