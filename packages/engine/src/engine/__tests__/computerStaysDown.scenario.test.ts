import { staysDown } from '@/simulation/ai/AIStayDown';
/**
 * A fallen 'Mech of the computer weighs lying where it is against getting up,
 * as MegaMek's does (48fcb2f64 PathEnumerator.java:338-341,
 * BasicPathRanker.java:2394).
 */
import { resolveTierParameters } from '@/simulation/ai/AITierRegistry';
import { AttackAI } from '@/simulation/ai/AttackAI';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattleSetting } from './catalogBattle';

const URBANMECH = 'battlemechs/2-star-league/standard/UrbanMech UM-R60';
const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

/** The UrbanMech on the ground at the start of its move. */
function fallen(
  enemy: string,
  distance: number,
  facing = Facing.North,
  setting: ICatalogBattleSetting = {},
) {
  const battle = catalogBattle(URBANMECH, distance, enemy, [], setting);
  const { session } = battle;
  while (session.getState().phase !== GamePhase.Movement)
    session.advancePhase();
  const { id, events, currentState } = session.getSession();
  session.appendEvent(
    createUnitFellEvent(
      id,
      events.length,
      currentState.turn,
      currentState.phase,
      'attacker',
      0,
      facing,
      0,
    ),
  );
  return battle;
}

/** Whether it tries to get up, with dice that pass every roll. */
function getsUpInTheBattle({ session, load }: ReturnType<typeof fallen>) {
  const before = session.getSession().events.length;
  load(Array.from({ length: 40 }, () => 6));
  session.runAITurn(GameSide.Player);
  return session
    .getSession()
    .events.slice(before)
    .some(({ type }) => type === GameEventType.UnitStood);
}

function getsUpInTheSimulator({
  session,
  attacker,
  target,
}: ReturnType<typeof fallen>) {
  const events: IGameEvent[] = [];
  runMovementUnitTurn({
    currentState: session.getSession().currentState,
    unitId: 'attacker',
    botPlayer: new BotPlayer(new SeededRandom(3)),
    grid: session.getGrid(),
    events,
    gameId: 'stays-down',
    weaponsByUnit: new Map([
      ['attacker', attacker.weapons],
      ['target', target.weapons],
    ]),
    movementCapabilitiesByUnit: new Map([
      ['attacker', { walkMP: 2, runMP: 3, jumpMP: 2 }],
    ]),
    d6Roller: () => 6,
  });
  return events.some(({ type }) => type === GameEventType.UnitStood);
}

describe.each([
  ['the live battle', getsUpInTheBattle],
  ['the simulator', getsUpInTheSimulator],
])('a fallen UrbanMech in %s', (_where, getsUp) => {
  it('stays down and shoots while an Awesome fires at it from afar', () => {
    expect(getsUp(fallen(AWESOME, 9))).toBe(false);
  });

  it('gets up when nothing threatens it', () => {
    expect(getsUp(fallen(LOCUST, 14))).toBe(true);
  });

  it('gets up when it cannot reach the one who fires at it', () => {
    expect(getsUp(fallen(AWESOME, 17))).toBe(true);
  });

  // Its autocannon arm still covers this side, but its back is open.
  it('gets up when the enemy is not ahead of it', () => {
    expect(getsUp(fallen(AWESOME, 9, Facing.Southwest))).toBe(true);
  });
});

// An Awesome 12 hexes away is in range, but further than sensors reach.
it.each([
  ['stays down when it knows of', false, false],
  ['gets up when it has not seen', true, true],
])('%s the enemy in range', (_what, fogOfWar, getsUp) => {
  const battle = fallen(AWESOME, 12, Facing.North, { fogOfWar });
  expect(getsUpInTheBattle(battle)).toBe(getsUp);
});

/** Whether it lies on in front of an Awesome instead of its picked move. */
function liesOn({
  hexesBack = 2,
  enemy = {},
  burning = false,
}: {
  hexesBack?: number;
  enemy?: Partial<IUnitGameState>;
  burning?: boolean;
}) {
  const { session, attacker, target } = fallen(AWESOME, 9);
  const { units } = session.getSession().currentState;
  const { position, facing } = units.attacker;
  const grid = session.getGrid();
  const hexes = new Map(grid.hexes);
  if (burning)
    hexes.set(coordToKey(position), {
      ...hexes.get(coordToKey(position))!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Fire, level: 1 },
      ]),
    });
  return staysDown({
    unit: toAIUnitState(units.attacker, attacker.weapons, 4),
    enemies: [toAIUnitState({ ...units.target, ...enemy }, target.weapons, 4)],
    grid: { ...grid, hexes },
    capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    move: {
      unitId: 'attacker',
      from: position,
      to: { q: position.q, r: position.r + hexesBack },
      facing,
      movementType: MovementType.Walk,
      mpUsed: 6,
      heatGenerated: 1,
    },
    rules: {
      attackAI: new AttackAI(),
      behavior: DEFAULT_BEHAVIOR,
      resource: resolveTierParameters(undefined).resource,
    },
  });
}

it.each([
  ['stays down rather than move away from the enemy', {}, true],
  ['gets up for a move towards the enemy', { hexesBack: -4 }, false],
  ['gets up when the enemy is shut down', { enemy: { shutdown: true } }, false],
  [
    'gets up when the enemy pilot is unconscious',
    { enemy: { pilotConscious: false } },
    false,
  ],
  ['gets up when its hex burns', { burning: true }, false],
])('%s', (_what, setting, stays) => {
  expect(liesOn(setting)).toBe(stays);
});

it.each([1, 2, 3, 4])(
  'ends the battle with units that may stay down (dice %i)',
  (seed) => {
    const { session, load } = fallen(AWESOME, 9);
    const random = new SeededRandom(seed);
    load(Array.from({ length: 20_000 }, () => random.nextInt(6) + 1));
    for (let phases = 0; phases < 600; phases++) {
      if (session.getState().status === GameStatus.Completed) break;
      session.runAITurn(GameSide.Player);
      session.runAITurn(GameSide.Opponent);
      session.advancePhase();
    }
    expect(session.getState().status).toBe(GameStatus.Completed);
  },
);
