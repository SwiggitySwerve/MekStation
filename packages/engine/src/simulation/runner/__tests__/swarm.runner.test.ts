/** The automatic simulator's squad swarms a 'Mech by the rules of a player's
 * battle (`battlearmor/swarmSession.ts`). */
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameState,
  MovementType,
} from '@/types/gameplay';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import {
  runAttackPhase,
  runMovementPhase,
  runPhysicalAttackPhase,
} from '../phases';
import { applyRunnerJumpShakeOff } from '../phases/swarmTurn';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';

/** Every die shows the same face. */
class Loaded extends SeededRandom {
  constructor(public face: number) {
    super(1);
  }
  override next(): number {
    return (this.face - 0.5) / 6;
  }
}

const SQUAD = 'squad';
const HOST = 'host';

/** A squad and an Atlas in one hex, and the phases of the simulator. */
function battle(squad: string) {
  const build = (id: string, side: GameSide, file: string) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r: 0 },
      fullUnit: readCatalogUnit(file),
    });
  const rider = build(SQUAD, GameSide.Player, squad);
  const host = build(
    HOST,
    GameSide.Opponent,
    'battlemechs/2-star-league/standard/Atlas AS7-D',
  );
  const events: IGameEvent[] = [];
  const random = new Loaded(5);
  const context = {
    botPlayer: new BotPlayer(random, DEFAULT_BEHAVIOR),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'swarm',
    random,
    grid: createMinimalGrid(8),
    weaponsByUnit: new Map([[SQUAD, rider.weapons]]),
  };
  const start: IGameState = {
    gameId: 'swarm',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: { [SQUAD]: rider.state, [HOST]: host.state },
    turnEvents: [],
  };
  const of = (type: GameEventType) =>
    events.filter((event) => event.type === type).map(({ payload }) => payload);
  return {
    start,
    events,
    random,
    context,
    of,
    fire: (state: IGameState) => runAttackPhase({ ...context, state }),
    melee: (state: IGameState) => runPhysicalAttackPhase({ ...context, state }),
    move: (state: IGameState) => runMovementPhase({ ...context, state }),
  };
}

const change = (
  state: IGameState,
  id: string,
  fields: Partial<IGameState['units'][string]>,
): IGameState => ({
  ...state,
  units: { ...state.units, [id]: { ...state.units[id], ...fields } },
});

/** The squad attached to a host that is shut down. */
function attached(squad: string) {
  const run = battle(squad);
  const state = run.fire(change(run.start, HOST, { shutdown: true }));
  return { ...run, state };
}

/** Its swarm does more than its guns and more than a leg attack. */
const SWARMER = 'battlearmor/Sylph Battle Armor XR(Sqd4)';

it('attaches in the weapon phase, hits its host next turn and rides along', () => {
  const { of, fire, state } = attached(SWARMER);
  expect(of(GameEventType.PhysicalAttackDeclared)).toEqual([
    expect.objectContaining({ attackType: 'swarm', targetId: HOST }),
  ]);
  expect(of(GameEventType.SwarmAttached)).toHaveLength(1);
  expect(of(GameEventType.SwarmDamage)).toEqual([]);
  expect(swarmHostId(state.units[SQUAD])).toBe(HOST);
  const next = fire({ ...state, turn: 2 });
  expect(of(GameEventType.SwarmDamage)).toHaveLength(1);
  expect(of(GameEventType.AttackDeclared)).toEqual([]);
  expect(swarmHostId(next.units[SQUAD])).toBe(HOST);
});

it('has no move of its own, and goes where its host goes', () => {
  const { events, move, state } = attached(SWARMER);
  const from = events.length;
  const after = move(change({ ...state, turn: 2 }, HOST, { shutdown: false }));
  expect(after.units[HOST].position).not.toEqual(state.units[HOST].position);
  expect(after.units[SQUAD].position).toEqual(after.units[HOST].position);
  expect(events.slice(from).filter(({ actorId }) => actorId === SQUAD)).toEqual(
    [],
  );
});

it("lets the host brush it off in the 'Mech's melee turn", () => {
  const { melee, of, random, state } = attached(SWARMER);
  random.face = 6;
  const after = melee(change({ ...state, turn: 2 }, HOST, { shutdown: false }));
  expect(of(GameEventType.PhysicalAttackDeclared)).toContainEqual(
    expect.objectContaining({ attackerId: HOST, attackType: 'brush-off' }),
  );
  expect(swarmHostId(after.units[SQUAD])).toBeUndefined();
  expect(after.units[HOST].swarmedByUnitId).toBeUndefined();
});

it('is thrown off by a jump the host controls, and not by one it does not', () => {
  const jumped = (face: number) => {
    const { context, of, random, state } = attached(SWARMER);
    random.face = face;
    const after = applyRunnerJumpShakeOff(
      change({ ...state, turn: 2, phase: GamePhase.Movement }, HOST, {
        shutdown: false,
        movementThisTurn: MovementType.Jump,
      }),
      context,
      () => face,
    );
    return {
      attached: swarmHostId(after.units[SQUAD]) !== undefined,
      left: of(GameEventType.SwarmDismounted).length,
    };
  };
  expect(jumped(6)).toEqual({ attached: false, left: 1 });
  expect(jumped(2)).toEqual({ attached: true, left: 0 });
});

it('lets go when it leaves the battle', () => {
  const { fire, of, state } = attached(SWARMER);
  const after = fire(
    change({ ...state, turn: 2 }, SQUAD, { isWithdrawing: true }),
  );
  expect(of(GameEventType.SwarmDamage)).toEqual([]);
  expect(of(GameEventType.SwarmDismounted)).toEqual([
    expect.objectContaining({ cause: 'let_go' }),
  ]);
  expect(swarmHostId(after.units[SQUAD])).toBeUndefined();
});
