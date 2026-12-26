/**
 * Mines met on the way (MegaMek 48fcb2f64 MovePathHandler.java:4053-4110):
 * the unit rolls in the mined hex, a fall ends the move there, and a unit still
 * up walks on and acts again with the MP it has left.
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import {
  catalogBattle,
  type ICatalogBattleSetting,
} from '@/engine/__tests__/catalogBattle';
import { executeAuthoritativeAIMovement } from '@/engine/aiMovementResolution';
import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
  PSRTrigger,
  TerrainType,
} from '@/types/gameplay';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import { deriveState } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
/** Both leg structures are hurt, and 20 damage comes together. */
const FIELD: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 10,
};
/** One critical hit on the foot of a leg, which asks for a roll. */
const FOOT = [4, 4, 1, 4];
/** Goes off; the left foot is hit and the right leg takes no critical hit. */
const BLAST = [6, 6, ...FOOT, 1, 1];
/** The roll passed, or failed. A player's die reads a pair. */
const UP = [6, 6, 6, 6];
const DOWN = [1, 1, 1, 1];
/** Hurts both leg structures, and leaves them standing after a fall. */
const LIGHTER: IRepresentedMinefieldState = { ...FIELD, damagePerLeg: 9 };

type Event = GameEventType;

/** A Locust stopped before it moves, with `field` that many hexes ahead. */
function scene({
  unit = LOCUST,
  apart = 6,
  at = 1,
  field = FIELD,
  recordedBefore = false,
  setting = () => ({}),
}: {
  readonly unit?: string;
  /** Hexes to the target; at 10, as deployed, nobody walks first. */
  readonly apart?: number;
  readonly at?: number;
  readonly field?: IRepresentedMinefieldState;
  /** Without what the opening says today. */
  readonly recordedBefore?: boolean;
  readonly setting?: (
    ahead: (hexes: number) => { q: number; r: number },
  ) => ICatalogBattleSetting;
} = {}) {
  const scout = catalogBattle(unit, apart);
  const start = scout.session.getSession().currentState.units.attacker.position;
  const ahead = (hexes: number) => ({ q: start.q, r: start.r - hexes });
  const battle = catalogBattle(unit, apart, undefined, [], {
    minefields: { [`${ahead(at).q},${ahead(at).r}`]: field },
    ...setting(ahead),
  });
  const session = () => battle.session.getSession();
  while (session().currentState.phase !== GamePhase.Movement)
    battle.session.advancePhase();
  if (recordedBefore) {
    const held = battle.session as unknown as { session: IGameSession };
    const [opening, ...rest] = held.session.events;
    const payload = { ...(opening.payload as IGameCreatedPayload) };
    Reflect.deleteProperty(payload, 'minesMetOnTheWay');
    const events = [{ ...opening, payload }, ...rest];
    const currentState = { ...held.session.currentState };
    Reflect.deleteProperty(currentState, 'minesMetOnTheWay');
    stampFoldRevision(currentState, events);
    held.session = { ...held.session, events, currentState };
  }
  const mover = () => session().currentState.units.attacker;
  /** What the order adds to the log. */
  const go = (
    hexes: number,
    dice: readonly number[] = [],
    type = MovementType.Walk,
  ) => {
    const from = session().events.length;
    battle.load(dice);
    battle.session.applyMovement(
      'attacker',
      ahead(hexes),
      mover().facing,
      type,
    );
    return session().events.slice(from);
  };
  return { battle, session, mover, ahead, go };
}

const of = (events: readonly IGameEvent[], type: Event) =>
  events.filter((event) => event.type === type);
const at = (events: readonly IGameEvent[], type: Event) =>
  events.findIndex((event) => event.type === type);
const stops = (events: readonly IGameEvent[]) =>
  of(events, GameEventType.MovementInterrupted).map(
    (event) => event.payload as IMovementInterruptedPayload,
  );

it('rolls at once, walks on and acts again when it stays up', () => {
  const { go, mover, ahead, session } = scene();

  const events = go(4, [...BLAST, ...UP]);

  expect(of(events, GameEventType.PSRResolved).length).toBeGreaterThan(0);
  expect(stops(events)).toEqual([
    expect.objectContaining({
      cause: 'mine',
      at: ahead(4),
      hexesMoved: 4,
      mpSpent: 4,
    }),
  ]);
  expect(mover()).toMatchObject({
    prone: false,
    position: ahead(4),
    lockState: LockState.Planning,
    hexesMovedThisTurn: 4,
    movingOnAfterFall: { mpSpent: 4, hexesMoved: 4, mine: true },
  });
  // The 20 damage of one phase is rolled for when the phase ends (:17837).
  expect(mover().pendingPSRs?.map((psr) => psr.reasonCode)).toEqual([
    PSRTrigger.PhaseDamage20Plus,
  ]);
  const { id, events: log, currentState } = session();
  expect(deriveState(id, log).units).toEqual(currentState.units);
  const registry = new ReplaySchemaRegistry({
    events: COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK,
  });
  const [stop] = of(events, GameEventType.MovementInterrupted);
  expect(registry.upcast(stop.type, 1, stop.payload).payload).toEqual(
    stop.payload,
  );

  go(5);
  expect(mover()).toMatchObject({
    position: ahead(5),
    hexesMovedThisTurn: 5,
    lockState: LockState.Locked,
  });
});

it('falls in the mined hex and moves on from there', () => {
  const { go, mover, ahead } = scene({ field: LIGHTER });

  const events = go(4, [...BLAST, ...DOWN]);

  expect(stops(events)).toEqual([
    expect.objectContaining({
      cause: 'fall',
      at: ahead(1),
      path: [ahead(0), ahead(1)],
      mpSpent: 1,
    }),
  ]);
  expect(at(events, GameEventType.PSRResolved)).toBeLessThan(
    at(events, GameEventType.MovementInterrupted),
  );
  expect(mover()).toMatchObject({
    prone: true,
    position: ahead(1),
    lockState: LockState.Planning,
    movingOnAfterFall: { mpSpent: 1, hexesMoved: 1 },
    pendingPSRs: [],
  });
});

it('gives no further move after a blast on the last step', () => {
  const { go, mover } = scene();

  const events = go(1, [...BLAST, ...UP]);

  expect(of(events, GameEventType.PSRResolved).length).toBeGreaterThan(0);
  expect(stops(events)).toEqual([]);
  expect(mover().lockState).toBe(LockState.Locked);
});

it('gives no further move when nothing goes off', () => {
  const { go, mover } = scene();

  expect(stops(go(4, [1, 1]))).toEqual([]);
  expect(mover().lockState).toBe(LockState.Locked);
});

it('meets the mine before the water of a later hex, and none past a fall', () => {
  const wet = scene({ setting: (ahead) => ({ water: [ahead(2)] }) });
  const events = wet.go(3, [...BLAST, ...UP, ...DOWN]);
  expect(at(events, GameEventType.DamageApplied)).toBeLessThan(
    events.findIndex(
      ({ type, payload }) =>
        type === GameEventType.PSRTriggered &&
        (payload as { reasonCode?: string }).reasonCode ===
          PSRTrigger.EnteringWater,
    ),
  );
  expect(wet.mover()).toMatchObject({ prone: true, position: wet.ahead(2) });

  const past = scene({ at: 3, setting: (ahead) => ({ water: [ahead(2)] }) });
  expect(of(past.go(4, DOWN), GameEventType.MinefieldChanged)).toEqual([]);
  expect(past.mover().position).toEqual(past.ahead(2));
});

it('acts again after an EMP mine that only shook it', () => {
  // 7 or more on two dice is interference at most for a 'Mech.
  const { go, mover } = scene({
    field: { type: 'emp', damagePerLeg: 0, density: 5 },
  });

  const events = go(4, [3, 4, 3, 4]);

  expect(
    of(events, GameEventType.EmpMinefieldEffectApplied).length,
  ).toBeGreaterThan(0);
  expect(mover().lockState).toBe(
    mover().shutdown ? LockState.Locked : LockState.Planning,
  );
});

it('lets a vehicle act again too, unless the mine stopped it', () => {
  const { go, mover } = scene({
    unit: 'vehicles/Demolisher Heavy Tank (Defensive)',
    field: { type: 'conventional', density: 5, damagePerLeg: 0 },
  });

  const events = go(2, [6, 6]);

  expect(stops(events)).toEqual([expect.objectContaining({ cause: 'mine' })]);
  expect(mover()).toMatchObject({
    lockState: LockState.Planning,
    movingOnAfterFall: { mine: true },
  });
});

/** A tank runs over a mine two hexes on, with road from `roadFrom` to the end
 * but not in `gap`, and says what the road is worth to it then. */
function overTheMineOnRoad(roadFrom: number, gap?: number) {
  const { go, mover, battle, session } = scene({
    unit: 'vehicles/Demolisher Heavy Tank (Defensive)',
    at: 2,
    field: { type: 'conventional', density: 5, damagePerLeg: 0 },
    setting: (hex) => ({
      terrain: Array.from({ length: 7 - roadFrom }, (_, i) => i + roadFrom)
        .filter((hexes) => hexes !== gap)
        .map((hexes) => ({
          ...hex(hexes),
          features: [{ type: TerrainType.Road, level: 1 }],
        })),
    }),
  });
  // The mine goes off, hits the front and leaves the tracks whole.
  const [stop] = stops(go(3, [6, 6, 3, 3, 1, 1], MovementType.Run));
  const reach = deriveReachableHexes(
    mover(),
    MovementType.Run,
    battle.session.getGrid(),
    battle.session.getMovementCapability('attacker')!,
  )
    .filter(({ reachable }) => reachable)
    .map(({ mpCost }) => mpCost);
  return { stop, mover, session, flank: Math.max(...reach) };
}

it.each([
  ['keeps the road bonus it earned at the start', 0, undefined, false],
  ['keeps it when it left the road in between', 0, 2, false],
  ['gets none on a road it came to later', 1, undefined, true],
])('a vehicle %s', (_what, roadFrom, gap, lost) => {
  const { stop, mover, session, flank } = overTheMineOnRoad(roadFrom, gap);
  expect(stop).toMatchObject({ cause: 'mine' });
  expect(stop?.roadBonusLost).toBe(lost || undefined);
  expect(mover().roadBonusLost).toBe(lost || undefined);
  // It flanks 5; what it spent before the mine is counted in.
  expect(flank).toBe(lost ? 5 : 6);
  const { events, id } = session();
  expect(deriveState(id, events).units.attacker.roadBonusLost).toBe(
    lost || undefined,
  );
});

it('makes another unit a vibrabomb catches roll at once too', () => {
  // The Atlas stands on it; a Locust next door sets it off.
  const { go, mover, session } = scene({
    at: 6,
    field: { type: 'vibrabomb', density: 45, setting: 10, damagePerLeg: 0 },
  });

  // Nine blows of five on one leg; the last one reaches the foot.
  const events = go(5, [...Array<number>(9).fill(3), ...FOOT]);

  const rolls = of(events, GameEventType.PSRResolved);
  expect(rolls.length).toBeGreaterThan(0);
  for (const { payload } of rolls)
    expect(payload).toMatchObject({
      unitId: 'target',
      reasonCode: PSRTrigger.FootActuatorHit,
    });
  expect(
    session()
      .currentState.units.target.pendingPSRs?.map((psr) => psr.reasonCode)
      .filter((code) => code === PSRTrigger.FootActuatorHit),
  ).toEqual([]);
  // It went off on the last step, so the Locust is done.
  expect(mover().lockState).toBe(LockState.Locked);
});

// At half gravity an UrbanMech walks 4 MP; at 1 G it could run only 3.
describe('the roll for extreme gravity', () => {
  const light = {
    unit: 'battlemechs/2-star-league/standard/UrbanMech UM-R60',
    apart: 10,
    field: { ...FIELD, damagePerLeg: 15 },
  };
  const half = {
    conditions: { ...DEFAULT_ENVIRONMENTAL_CONDITIONS, gravity: 0.5 },
  };
  const ones = Array.from({ length: 60 }, () => 1);
  const codes = (events: readonly IGameEvent[]) =>
    of(events, GameEventType.PSRResolved).map(
      ({ payload }) => (payload as { reasonCode?: string }).reasonCode,
    );

  it('comes after the blast in the last hex, before what the blast owes', () => {
    const { go, mover, ahead } = scene({
      ...light,
      at: 4,
      setting: () => half,
    });
    const events = go(4, [6, 6, ...FOOT, ...ones]);

    expect(codes(events).slice(0, 2)).toEqual([
      PSRTrigger.ExtremeGravity,
      PSRTrigger.FootActuatorHit,
    ]);
    expect(at(events, GameEventType.MinefieldChanged)).toBeGreaterThan(-1);
    expect(
      codes(events).filter((code) => code === PSRTrigger.ExtremeGravity),
    ).toHaveLength(1);
    expect(mover()).toMatchObject({ prone: true, position: ahead(4) });
  });

  const wet = (hexes: number) =>
    scene({
      ...light,
      at: 5,
      setting: (ahead) => ({ ...half, water: [ahead(hexes)] }),
    });

  it('is still owed when the unit falls in its last hex', () => {
    expect(codes(wet(3).go(3, ones))).toEqual([
      PSRTrigger.EnteringWater,
      PSRTrigger.ExtremeGravity,
    ]);
  });

  it('is not owed when the unit falls before that', () => {
    expect(codes(wet(2).go(3, ones))).toEqual([PSRTrigger.EnteringWater]);
  });
});

it('keeps the order of a battle recorded before', () => {
  const { go, mover, ahead } = scene({ recordedBefore: true });

  const events = go(4, BLAST);

  expect(of(events, GameEventType.PSRResolved)).toEqual([]);
  expect(stops(events)).toEqual([]);
  expect(mover()).toMatchObject({
    position: ahead(4),
    lockState: LockState.Locked,
  });
  expect(mover().pendingPSRs?.map((psr) => psr.reasonCode)).toEqual(
    expect.arrayContaining([PSRTrigger.FootActuatorHit]),
  );
});

/**
 * A computer that orders the walk of four hexes, and what it likes after a
 * mine on the way. It sees no enemy and no weapons, which the two drivers
 * describe differently, so the same seed picks the same move in both.
 */
const walker = ({ mover, ahead }: ReturnType<typeof scene>, seed = 1) => {
  const bot = new BotPlayer(new SeededRandom(seed));
  return {
    playMovementPhase: (
      ...[unit, grid, capability]: Parameters<BotPlayer['playMovementPhase']>
    ) =>
      unit.mpSpent
        ? bot.playMovementPhase(
            { ...unit, heat: 0, weapons: [] },
            grid,
            capability,
            [],
          )
        : {
            type: GameEventType.MovementDeclared,
            payload: {
              unitId: 'attacker',
              from: ahead(0),
              to: ahead(4),
              facing: mover().facing,
              movementType: MovementType.Walk,
              path: [0, 1, 2, 3, 4].map(ahead),
              mpUsed: 4,
              heatGenerated: 1,
            },
          },
  } as never;
};

const CAPABILITY = { walkMP: 8, runMP: 12, jumpMP: 8 };

/** The same first order given by the computer and by the simulator. */
function bothDrivers(
  made: ReturnType<typeof scene>,
  roll: readonly number[],
  {
    capability = CAPABILITY,
    seed = 1,
    simulated: simulatorRoll = roll.slice(0, roll.length / 2),
  }: {
    readonly capability?: typeof CAPABILITY;
    readonly seed?: number;
    readonly simulated?: readonly number[];
  } = {},
) {
  const movementByUnit = new Map([['attacker', capability]]);
  const grid = gridWithUnitOccupants(
    made.battle.session.getGrid(),
    made.session().currentState.units,
    made.mover(),
    movementByUnit,
    made.session().currentState,
  );
  /** The simulator's die reads one die, not a pair. */
  const dice = (rolled: readonly number[]) => {
    const queue = [...BLAST, ...rolled];
    return () => queue.shift() ?? 6;
  };
  const { session } = made;
  const acted = executeAuthoritativeAIMovement({
    session: session(),
    grid,
    movementByUnit,
    unitId: 'attacker',
    unit: made.mover(),
    capability,
    botPlayer: walker(made, seed),
    weaponsByUnit: new Map(),
    gunneryByUnit: new Map(),
    d6Roller: dice(roll),
  });
  const simulated: IGameEvent[] = [];
  const after = runMovementUnitTurn({
    currentState: session().currentState,
    unitId: 'attacker',
    botPlayer: walker(made, seed),
    grid,
    events: simulated,
    gameId: session().id,
    movementCapabilitiesByUnit: movementByUnit,
    d6Roller: dice(simulatorRoll),
  });
  return {
    acted,
    played: acted.events.slice(session().events.length),
    simulated,
    after,
  };
}

const orders = (events: readonly IGameEvent[]) =>
  of(events, GameEventType.MovementDeclared).map(
    (event) => event.payload as IMovementDeclaredPayload,
  );

// A prone unit's paths begin with getting up (MovePath.java:1688-1701), and
// staying down, only standing and going on are ranked in one list
// (PathEnumerator.java:318-341, Princess.java:4005).
it.each([1, 2, 3, 4, 5, 6, 7, 8])(
  'has the computer and the simulator stand up and go on after a fall, seed %i',
  (seed) => {
    const made = scene({ field: LIGHTER });
    const { acted, played, simulated, after } = bothDrivers(made, DOWN, {
      seed,
    });

    expect(stops(played)[0]).toMatchObject({
      cause: 'fall',
      at: made.ahead(1),
      mpSpent: 1,
    });
    expect(stops(simulated)[0]).toEqual(stops(played)[0]);
    const [, second, ...more] = orders(played);
    expect(more).toEqual([]);
    expect(second).toMatchObject({
      from: made.ahead(1),
      standUpAttempt: true,
      standUpSucceeded: true,
      afterFall: true,
    });
    expect(second.to).not.toEqual(made.ahead(1));
    // One MP before the fall and two to stand come out of the same MP.
    expect(second.mpUsed).toBeGreaterThan(3);
    expect(second.mpUsed).toBeLessThanOrEqual(
      second.movementType === MovementType.Walk ? 8 : 12,
    );

    expect(orders(simulated)[1]).toMatchObject(second);
    const ended = { prone: false, position: second.to };
    expect(acted.currentState.units.attacker).toMatchObject({
      ...ended,
      lockState: LockState.Locked,
    });
    expect(after.units.attacker).toMatchObject(ended);
    expect(after.units.attacker.movingOnAfterFall).toBeUndefined();
  },
);

it('has both try again after a failed stand, with the MP it cost gone', () => {
  const made = scene({ field: LIGHTER });
  // The fall takes the sixes for its place and damage, then the try fails.
  const sixes = (count: number) => Array<number>(count).fill(6);
  const { played, simulated } = bothDrivers(
    made,
    [...DOWN, ...sixes(14), 1, 1, 1, 1],
    { seed: 2, simulated: [1, 1, ...sixes(7), 1, 1] },
  );

  const [, failed, stood] = orders(played);
  expect(failed).toMatchObject({
    to: made.ahead(1),
    standUpSucceeded: false,
    // Whatever it stood up for, it has only walked (MovePathHandler.java:3053).
    movementType: MovementType.Walk,
    mpUsed: 3,
  });
  expect(stood).toMatchObject({
    standUpSucceeded: true,
    movementType: MovementType.Run,
  });
  expect(stood.to).not.toEqual(made.ahead(1));
  expect(stood.mpUsed).toBeGreaterThan(5);
  expect(orders(simulated).slice(1)).toMatchObject([failed, stood]);
});

// MegaMek gives the unit another turn, which its computer plays like any
// other: BotClient.java:883-886, Princess.java:4005.
it.each([1, 2, 3, 4, 5, 6, 7, 8])(
  'has the computer and the simulator run on past a mine, seed %i',
  (seed) => {
    const made = scene({ field: LIGHTER });
    const { acted, played, simulated, after } = bothDrivers(made, UP, { seed });

    expect(stops(played)).toEqual([
      expect.objectContaining({ cause: 'mine', at: made.ahead(4), mpSpent: 4 }),
    ]);
    const [, second, ...more] = orders(played);
    expect(more).toEqual([]);
    expect(second.from).toEqual(made.ahead(4));
    expect(second.to).not.toEqual(made.ahead(4));
    // It cannot jump, and the MP of the first order counts.
    expect([MovementType.Walk, MovementType.Run]).toContain(
      second.movementType,
    );
    expect(second.mpUsed).toBeGreaterThan(4);
    expect(second.mpUsed).toBeLessThanOrEqual(
      second.movementType === MovementType.Walk ? 8 : 12,
    );
    expect(second).toMatchObject({ afterFall: true });
    expect(second.hexesMoved).toBeGreaterThan(4);

    expect(orders(simulated)[1]).toMatchObject(second);
    const ended = {
      position: second.to,
      hexesMovedThisTurn: second.hexesMoved,
      movementThisTurn: second.movementType,
    };
    expect(acted.currentState.units.attacker).toMatchObject({
      ...ended,
      lockState: LockState.Locked,
    });
    expect(after.units.attacker).toMatchObject(ended);
    expect(after.units.attacker.movingOnAfterFall).toBeUndefined();
  },
);

it('has the computer run on when the first order used its walk', () => {
  const made = scene({ field: LIGHTER });
  const { played, simulated } = bothDrivers(made, UP, {
    capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
  });

  const [, second] = orders(played);
  expect(second).toMatchObject({ movementType: MovementType.Run });
  expect(orders(simulated)[1]).toMatchObject(second);
});

it('ends the move of a computer that has no hex left to go to', () => {
  const made = scene({ field: LIGHTER });
  const session = made.session();
  const bot: BotPlayer = walker(made);
  const nowhere = {
    playMovementPhase: (...input: Parameters<BotPlayer['playMovementPhase']>) =>
      input[0].mpSpent ? null : bot.playMovementPhase(...input),
  } as never;
  const queue = [...BLAST, ...UP];

  const acted = executeAuthoritativeAIMovement({
    session,
    grid: made.battle.session.getGrid(),
    movementByUnit: new Map([['attacker', CAPABILITY]]),
    unitId: 'attacker',
    unit: made.mover(),
    capability: CAPABILITY,
    botPlayer: nowhere,
    weaponsByUnit: new Map(),
    gunneryByUnit: new Map(),
    d6Roller: () => queue.shift() ?? 6,
  });

  expect(acted.currentState.units.attacker).toMatchObject({
    position: made.ahead(4),
    hexesMovedThisTurn: 4,
    lockState: LockState.Locked,
  });
});
