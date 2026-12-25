/**
 * Mines met on the way (MegaMek 48fcb2f64 MovePathHandler.java:4053-4110):
 * the unit rolls in the mined hex, a fall ends the move there, and a unit still
 * up walks on and acts again with the MP it has left.
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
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
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  GameEventType,
  GamePhase,
  LockState,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
/** Both leg structures are hurt, and 20 damage comes together. */
const FIELD: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 10,
};
/** Goes off; neither leg takes a critical hit. */
const BLAST = [6, 6, 1, 1, 1, 1];
/** Two rolls passed, or the first failed. A player's die reads a pair. */
const UP = [6, 6, 6, 6, 6, 6, 6, 6];
const DOWN = [1, 1, 1, 1];
/** Hurts both leg structures, and leaves them standing after a fall. */
const LIGHTER: IRepresentedMinefieldState = { ...FIELD, damagePerLeg: 9 };

type Event = GameEventType;

/** A Locust stopped before it moves, with `field` that many hexes ahead. */
function scene({
  unit = LOCUST,
  at = 1,
  field = FIELD,
  recordedBefore = false,
  setting = () => ({}),
}: {
  readonly unit?: string;
  readonly at?: number;
  readonly field?: IRepresentedMinefieldState;
  /** Without what the opening says today. */
  readonly recordedBefore?: boolean;
  readonly setting?: (
    ahead: (hexes: number) => { q: number; r: number },
  ) => ICatalogBattleSetting;
} = {}) {
  const scout = catalogBattle(unit, 6);
  const start = scout.session.getSession().currentState.units.attacker.position;
  const ahead = (hexes: number) => ({ q: start.q, r: start.r - hexes });
  const battle = catalogBattle(unit, 6, undefined, [], {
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

it('makes another unit a vibrabomb catches roll at once too', () => {
  // The Atlas stands on it; a Locust next door sets it off.
  const { go, mover, session } = scene({
    at: 6,
    field: { type: 'vibrabomb', density: 45, setting: 10, damagePerLeg: 0 },
  });

  const events = go(5);

  const rolls = of(events, GameEventType.PSRResolved);
  expect(rolls.length).toBeGreaterThan(0);
  for (const { payload } of rolls)
    expect(payload).toMatchObject({
      unitId: 'target',
      reasonCode: PSRTrigger.LegDamage,
    });
  expect(
    session()
      .currentState.units.target.pendingPSRs?.map((psr) => psr.reasonCode)
      .filter((code) => code === PSRTrigger.LegDamage),
  ).toEqual([]);
  // It went off on the last step, so the Locust is done.
  expect(mover().lockState).toBe(LockState.Locked);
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
    expect.arrayContaining([PSRTrigger.LegDamage]),
  );
});

/** A computer that orders the walk of four hexes. */
const walker = ({ mover, ahead }: ReturnType<typeof scene>) =>
  ({
    playMovementPhase: () => ({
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
    }),
  }) as never;

it.each([
  ['stays up', UP, 4, false],
  ['falls', DOWN, 1, true],
] as const)(
  'plays the same for the computer and the simulator when it %s',
  (_name, roll, hexes, fell) => {
    const made = scene({ field: LIGHTER });
    const capability = { walkMP: 8, runMP: 12, jumpMP: 0 };
    const movementByUnit = new Map([['attacker', capability]]);
    const grid = made.battle.session.getGrid();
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
      botPlayer: walker(made),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: dice(roll),
    });
    const simulated: IGameEvent[] = [];
    const after = runMovementUnitTurn({
      currentState: session().currentState,
      unitId: 'attacker',
      botPlayer: walker(made),
      grid,
      events: simulated,
      gameId: session().id,
      movementCapabilitiesByUnit: movementByUnit,
      d6Roller: dice(roll.slice(0, roll.length / 2)),
    });

    const played = acted.events.slice(session().events.length);
    const [stop] = stops(played);
    expect(stop).toMatchObject({
      cause: fell ? 'fall' : 'mine',
      at: made.ahead(hexes),
      mpSpent: hexes,
    });
    expect(stops(simulated)[0]).toEqual(stop);
    // A computer stands up with what is left, or ends its move.
    expect(acted.currentState.units.attacker).toMatchObject({
      prone: false,
      lockState: LockState.Locked,
      position: made.ahead(hexes),
    });
    expect(after.units.attacker).toMatchObject({
      prone: false,
      position: made.ahead(hexes),
    });
    expect(after.units.attacker.movingOnAfterFall).toBeUndefined();
  },
);
