/** Nobody outside a building strikes a unit inside it: not by order, in the
 * forecast, in an order an older save left open, nor by the computer. */
import type {
  IHexCoordinate,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import {
  legalPhysicalOptions,
  physicalOptionsByTarget,
} from '@/lib/battle-session/planning/physicalAttackOptions';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  declareRunnerPhysicalAttack,
  type IRunnerPhysicalTurnOptions,
  resolveRunnerPhysicalAttack,
} from '@/simulation/runner/phases/physicalAttackTurn';
import {
  Facing,
  GameEventType,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { shouldAIDodge } from '../aiPhysicalAttack';
import { changeUnit, place } from './catalogBattle';
import { expectReplay, of } from './catalogSupport.test-helpers';
import {
  closeQuarters,
  computerAttacks,
  type MeleeBattle,
  playerKick,
} from './meleeBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

const at = ({ session }: MeleeBattle, id: string): IHexCoordinate =>
  session.getSession().currentState.units[id]!.position;

/** One building on the hexes of `ids`. */
const build = (battle: MeleeBattle, ids: readonly string[], level = 2): void =>
  buildOn(
    battle,
    ids.map((id) => at(battle, id)),
    level,
  );

function buildOn(
  battle: MeleeBattle,
  places: readonly IHexCoordinate[],
  level = 2,
): void {
  const hexes = battle.session.getGrid().hexes as Map<
    string,
    { terrain: string }
  >;
  for (const key of places.map(coordToKey))
    hexes.set(key, {
      ...hexes.get(key)!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level,
          constructionFactor: 40,
          buildingId: 'depot',
        },
      ]),
    });
}

/** How each blow ended: the reason it was refused, or whether it hit. */
const endings = (events: readonly IGameEvent[]) =>
  of<IPhysicalAttackResolvedPayload>(
    events,
    GameEventType.PhysicalAttackResolved,
  ).map(({ hit, location }) => (hit ? 'hit' : location));
const outcomes = ({ session }: MeleeBattle) =>
  endings(session.getSession().events);

const offered = ({ session }: MeleeBattle) =>
  legalPhysicalOptions(
    physicalOptionsByTarget(
      session.getSession(),
      new Map([
        ['attacker', 100],
        ['target', 100],
      ]),
      'attacker',
      session.getGrid(),
    ).target,
  ).map(({ attackType }) => attackType);

describe('a unit outside a building', () => {
  it.each([
    ["a 'Mech", ATLAS, 2],
    ["a 'Mech whose head stands out", ATLAS, 1],
    ['a platoon', PLATOON, 1],
  ])('cannot strike %s inside, and is told why', (_name, target, level) => {
    const battle = closeQuarters(ATLAS, target);
    expect(offered(battle)).toContain('kick');
    build(battle, ['target'], level);
    expect(offered(battle)).toEqual([]);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toEqual([]);
    expect(outcomes(battle)).toEqual(['TargetInsideBuilding']);
    expectReplay(battle);
  });

  it('does not land a blow that an older save left open', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toHaveLength(1);
    build(battle, ['target']);
    battle.load([6, 6, 3]);
    battle.session.advancePhase();
    expect(outcomes(battle)).toEqual(['TargetInsideBuilding']);
    expectReplay(battle);
  });

  it('strikes a unit next to the building', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['attacker']);
    battle.session.completePhysicalAttack('target');
    expect(playerKick(battle)).toHaveLength(1);
    battle.load([6, 6, 3]);
    battle.session.advancePhase();
    expect(outcomes(battle)).toEqual(['hit']);
  });
});

it("lets a 'Mech in a one-story building stamp on the platoon beside it", () => {
  const battle = closeQuarters(ATLAS, PLATOON);
  place(battle.session, { attacker: at(battle, 'target') });
  build(battle, ['target'], 1);
  battle.session.completePhysicalAttack('target');
  expect(playerKick(battle)).toHaveLength(1);
  battle.load([6, 6, 3]);
  battle.session.advancePhase();
  expect(outcomes(battle)).toEqual(['hit']);
});

/** MegaMek takes every to-hit before a blow lands (TWGameManager.java:12233-12240). */
describe('a push earlier in the phase', () => {
  /** The attacker pushes the target north; the friend stands next to both hexes. */
  function besideThePush(): MeleeBattle {
    const battle = closeQuarters(ATLAS, ATLAS, { friend: ATLAS });
    const { q, r } = at(battle, 'target');
    place(battle.session, { friend: { q: q - 1, r } });
    changeUnit(battle.session, 'friend', () => ({ facing: Facing.Northeast }));
    return battle;
  }
  /** One building: where the units of `inside` stand, and `north` of the target. */
  function raise(battle: MeleeBattle, inside: readonly string[]): void {
    const { q, r } = at(battle, 'target');
    buildOn(
      battle,
      inside.map((id) => (id === 'north' ? { q, r: r - 1 } : at(battle, id))),
    );
  }

  function inBattle(
    inside: readonly string[],
    raisedAfterTheOrders: readonly string[] = [],
  ): MeleeBattle {
    const battle = besideThePush();
    const { session } = battle;
    raise(battle, inside);
    session.completePhysicalAttack('target');
    session.applyPhysicalAttack('attacker', 'target', 'push');
    session.applyPhysicalAttack('friend', 'target', 'kick', 'rightLeg');
    raise(battle, raisedAfterTheOrders);
    battle.load(Array<number>(60).fill(6));
    session.advancePhase();
    return battle;
  }

  function inSimulator(inside: readonly string[]) {
    const battle = besideThePush();
    raise(battle, inside);
    const { session } = battle;
    const events: IGameEvent[] = [];
    const options = (
      unitId: string,
      attackType: 'push' | 'kick',
    ): IRunnerPhysicalTurnOptions => ({
      currentState: session.getSession().currentState,
      unitId,
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: 'simulated',
      d6Roller: () => 6,
      grid: session.getGrid(),
      attackTypes: [attackType],
    });
    const turns = [options('attacker', 'push'), options('friend', 'kick')];
    const blows = turns.flatMap(declareRunnerPhysicalAttack);
    let { currentState, grid } = turns[0]!;
    blows.forEach((blow, index) => {
      const next = { ...turns[index]!, currentState, grid };
      ({ state: currentState, grid } = resolveRunnerPhysicalAttack(next, blow));
    });
    return endings(events);
  }

  it.each([
    ['a battle', (inside: string[]) => outcomes(inBattle(inside))],
    ['the simulator', inSimulator],
  ])(
    'does not take a declared kick from the next unit in %s',
    (_name, play) => {
      expect(play([])).toEqual(['hit', 'hit']);
      expect(play(['north'])).toEqual(['hit', 'hit']);
    },
  );

  it('opens no building to a kick that an older save left open', () => {
    const indoors = ['attacker', 'target', 'north'];
    expect(outcomes(inBattle([], indoors))).toEqual([
      'hit',
      'TargetInsideBuilding',
    ]);
  });
});

describe('the computer, in a battle and in the simulator', () => {
  const choices = (battle: MeleeBattle) => {
    const { choice, simulated } = computerAttacks(
      battle,
      battle.session.getGrid(),
    );
    return [choice, ...simulated].filter(Boolean).length;
  };

  it('does not choose a blow at a unit inside', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    expect(choices(battle)).toBeGreaterThanOrEqual(2);
    build(battle, ['target']);
    expect(choices(battle)).toBe(0);
  });

  it('chooses one from inside the same building', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['attacker', 'target']);
    expect(choices(battle)).toBeGreaterThanOrEqual(2);
  });

  it('plays its melee turn without one', () => {
    const battle = closeQuarters(ATLAS, ATLAS);
    build(battle, ['target']);
    battle.session.runAITurn(GameSide.Player);
    battle.session.advancePhase();
    expect(
      of<IPhysicalAttackResolvedPayload>(
        battle.session.getSession().events,
        GameEventType.PhysicalAttackResolved,
      ).filter(({ attackerId }) => attackerId === 'attacker'),
    ).toEqual([]);
  });

  // It dodges when it may be struck and has no attack of its own.
  it.each([
    ['dodges in the open', [], true],
    ['does not dodge blows that cannot reach it', ['target'], false],
    ['dodges what shares its building', ['attacker', 'target'], true],
  ])('%s', (_name, inside, dodges) => {
    const battle = closeQuarters(ATLAS, ATLAS, {
      abilities: { target: ['dodge_maneuver'] },
    });
    build(battle, inside);
    const session = battle.session.getSession();
    expect(
      shouldAIDodge(
        {
          session,
          unit: session.currentState.units.target!,
          enemies: [],
          botPlayer: new BotPlayer(new SeededRandom(1)),
          weaponsByUnit: new Map(),
          gunneryByUnit: new Map(),
          pilotingByUnit: new Map(),
          grid: battle.session.getGrid(),
        },
        null,
      ),
    ).toBe(dodges);
  });
});
