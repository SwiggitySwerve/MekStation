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
  type IMovementDeclaredPayload,
  MovementType,
} from '@/types/gameplay';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import { BotPlayer } from '../../ai/BotPlayer';
import { DEFAULT_BEHAVIOR } from '../../ai/types';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import {
  runAttackPhase,
  runMovementPhase,
  runPhysicalAttackPhase,
} from '../phases';
import {
  applyRunnerSwarmsAfterMovement,
  dropRunnerRiders,
} from '../phases/swarmTurn';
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
function battle(
  squad: string,
  hostFile = 'battlemechs/2-star-league/standard/Atlas AS7-D',
) {
  const build = (id: string, side: GameSide, file: string) =>
    runnerConstruction({
      runnerUnitId: id,
      side,
      position: { q: 0, r: 0 },
      fullUnit: readCatalogUnit(file),
    });
  const rider = build(SQUAD, GameSide.Player, squad);
  const host = build(HOST, GameSide.Opponent, hostFile);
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
    movementCapabilitiesByUnit: new Map([
      [SQUAD, rider.movement],
      [HOST, host.movement],
    ]),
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

/** The squad already on a vehicle. */
function riding(squad: string, vehicle: string) {
  const run = battle(squad, vehicle);
  const rider = run.start.units[SQUAD].combatState;
  if (rider?.kind !== 'squad') throw new Error('No squad');
  const state = change(
    change(run.start, HOST, { swarmedByUnitId: SQUAD }),
    SQUAD,
    {
      combatState: {
        ...rider,
        state: { ...rider.state, swarmingUnitId: HOST },
      },
    },
  );
  return { ...run, state };
}

/** Its swarm does more than its guns and more than a leg attack. */
const SWARMER = 'battlearmor/Sylph Battle Armor XR(Sqd4)';
const JUMPER = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const WALKER = 'battlearmor/Angerona Scout Suit (Sqd5)';
const TANK = 'vehicles/Manticore Heavy Tank';
const VTOL = 'vehicles/Aeron Strike VTOL';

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
    const after = applyRunnerSwarmsAfterMovement(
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

it('is shaken off by a tank that drives on at flank speed', () => {
  const driven = (face: number) => {
    const { context, move, of, random, state } = riding(SWARMER, TANK);
    random.face = face;
    const { position: from, facing } = state.units[HOST];
    const ahead = hexNeighbors(hexNeighbors(from)[facing])[facing];
    jest.spyOn(context.botPlayer, 'playMovementPhase').mockReturnValue({
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: HOST,
        from,
        to: ahead,
        facing,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 0,
      },
    });
    const after = move(state);
    expect(of(GameEventType.MovementDeclared)).toEqual([
      expect.objectContaining({
        unitId: HOST,
        movementType: MovementType.Run,
        shakeOffSwarm: true,
      }),
    ]);
    // It pays for the drive and, for the order, flank less cruise MP.
    const [declared] = of(GameEventType.MovementDeclared) as [
      IMovementDeclaredPayload,
    ];
    const { walkMP, runMP } = context.movementCapabilitiesByUnit.get(HOST)!;
    expect(declared).toMatchObject({ to: ahead, hexesMoved: 2 });
    expect(declared.mpUsed).toBe(2 + runMP - walkMP);
    expect(after.units[HOST].position).toEqual(ahead);
    expect(after.units[SQUAD].position).toEqual(ahead);
    return {
      attached: swarmHostId(after.units[SQUAD]) !== undefined,
      left: of(GameEventType.SwarmDismounted),
    };
  };
  expect(driven(6)).toEqual({
    attached: false,
    left: [
      expect.objectContaining({ cause: 'dismount_roll', dismountDamage: 1 }),
    ],
  });
  expect(driven(1)).toEqual({ attached: true, left: [] });
});

it('is shaken off by a tank that stays in its hex when it plans no move', () => {
  const stayed = (face: number) => {
    const { context, move, of, random, state } = riding(SWARMER, TANK);
    random.face = face;
    jest.spyOn(context.botPlayer, 'playMovementPhase').mockReturnValue(null);
    const after = move(state);
    const { walkMP, runMP } = context.movementCapabilitiesByUnit.get(HOST)!;
    const { position, facing } = state.units[HOST];
    expect(of(GameEventType.MovementDeclared)).toEqual([
      expect.objectContaining({
        unitId: HOST,
        to: position,
        facing,
        hexesMoved: 0,
        movementType: MovementType.Run,
        mpUsed: runMP - walkMP,
        shakeOffSwarm: true,
      }),
    ]);
    expect(of(GameEventType.MovementInvalid)).toEqual([]);
    expect(after.units[HOST].position).toEqual(position);
    expect(after.units[SQUAD].position).toEqual(position);
    return {
      attached: swarmHostId(after.units[SQUAD]) !== undefined,
      left: of(GameEventType.SwarmDismounted).length,
    };
  };
  expect(stayed(6)).toEqual({ attached: false, left: 1 });
  expect(stayed(1)).toEqual({ attached: true, left: 0 });
});

it('falls with a VTOL that the fire brings down, unless it flies', () => {
  const fallen = (squad: string) => {
    const { context, of, state } = riding(squad, VTOL);
    const vtol = state.units[HOST].combatState;
    if (vtol?.kind !== 'vehicle') throw new Error('No VTOL');
    const before = change(state, HOST, {
      combatState: { ...vtol, state: { ...vtol.state, altitude: 3 } },
    });
    const { swarmedByUnitId: _cut, ...wreck } = before.units[HOST];
    const after = dropRunnerRiders(
      { currentState: before, events: [...context.events] },
      {
        ...before,
        units: { ...before.units, [HOST]: { ...wreck, destroyed: true } },
      },
      context,
      () => 3,
      context.movementCapabilitiesByUnit,
    );
    expect(swarmHostId(after.units[SQUAD])).toBeUndefined();
    return of(GameEventType.SwarmDismounted);
  };
  expect(fallen(JUMPER)).toEqual([
    expect.objectContaining({ cause: 'target_destroyed', dismountDamage: 0 }),
  ]);
  expect(fallen(WALKER)).toEqual([
    expect.objectContaining({ cause: 'target_destroyed', dismountDamage: 3 }),
  ]);
});
