/**
 * A computer pilot with Zweihander swings with both hands when that hits
 * hardest, and then rolls for criticals in the arm that swung
 * (MegaMek 48fcb2f64 TWGameManager.java:12322-12335).
 */
import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';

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

/** The swing of a two-handed hatchet, resolved with every die showing `die`. */
const SWINGS: Record<string, (die: number) => readonly IGameEvent[]> = {
  'a live battle': (die) => {
    const { session, load } = catalogBattle(ATLAS, 1, HATCHETMAN, [], {
      abilities: { target: ['zweihander'] },
    });
    while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack)
      session.advancePhase();
    session.runAITurn(GameSide.Opponent);
    load(Array<number>(40).fill(die));
    session.advancePhase();
    return session.getSession().events;
  },
  'the simulator': (die) => {
    const session = melee(['zweihander']);
    const events: IGameEvent[] = [];
    runPhysicalAttackForUnit({
      currentState: session.getSession().currentState,
      unitId: 'target',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: 'melee',
      random: new SeededRandom(1),
      d6Roller: () => die,
      grid: session.getGrid(),
    });
    return events;
  },
};

const ownCriticals = (events: readonly IGameEvent[]) =>
  events.flatMap((event) => {
    if (event.type !== GameEventType.CriticalHitResolved) return [];
    const { unitId, location } = event.payload as {
      unitId: string;
      location: string;
    };
    return unitId === 'target' ? [location] : [];
  });

describe.each(Object.entries(SWINGS))('in %s', (_, swing) => {
  it('a two-handed swing rolls on the critical table', () => {
    // 2 + 2 is below the 8 a critical takes.
    expect(ownCriticals(swing(2))).toEqual([]);
    // 4 + 4 takes one slot of the arm holding the hatchet.
    expect(ownCriticals(swing(4))).toEqual(['right_arm']);
  });
});
