/**
 * What a move cut short counts as: the kind of move it had reached, for heat,
 * for the unit's own fire and against it (MegaMek 48fcb2f64
 * MovePathHandler.java:3115-3117, 1235; HeatResolver.java:88-107).
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { executeAuthoritativeAIMovement } from '@/engine/aiMovementResolution';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  type Facing,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createHeatGeneratedEvent } from '@/utils/gameplay/gameEvents/statusHeat';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { walkedTo } from '@/utils/gameplay/gameSessionMoveStop';
import { deriveState } from '@/utils/gameplay/gameState';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';
import { countedWhenStopped } from '@/utils/gameplay/movement/kindReached';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';

const RUBBLE = JSON.stringify([{ type: TerrainType.Rubble, level: 1 }]);

const unit = (id: string, side: GameSide): IGameUnit =>
  ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitType: 'BattleMech',
    tonnage: 50,
  }) as IGameUnit;

const dice = (first: readonly number[]) => {
  const queue = [...first];
  return diceRollerFromD6(() => queue.shift() ?? 6);
};

/** `m1` runs four hexes straight on and falls in rubble on the way. */
function run(options: {
  readonly rubbleAt: number;
  readonly walkMP?: number;
  readonly heat?: number;
  readonly type?: MovementType;
}) {
  const walkMP = options.walkMP ?? 4;
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: ['tacops_sprint'],
    },
    [unit('m1', GameSide.Player), unit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  if (options.heat)
    session = appendEvent(
      session,
      createHeatGeneratedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        session.currentState.phase,
        'm1',
        options.heat,
        'environment',
        options.heat,
      ),
    );
  const { position, facing } = session.currentState.units.m1!;
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  const route = [0, 1, 2, 3, 4].map((i) => ({
    q: position.q + delta.q * i,
    r: position.r + delta.r * i,
  }));
  const rough = route[options.rubbleAt]!;
  const hexes = new Map<string, IHex>();
  for (let q = -12; q <= 12; q++)
    for (let r = -12; r <= 12; r++)
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: rough.q === q && rough.r === r ? RUBBLE : TerrainType.Clear,
        elevation: 0,
      });
  const grid: IHexGrid = { config: { radius: 12 }, hexes };
  const order = (
    from: IGameSession,
    path: typeof route,
    movementType: MovementType,
    first: readonly number[] = [],
    turnTo: Facing = facing,
  ) =>
    applyInteractiveSessionMovement({
      session: from,
      grid,
      movementByUnit: new Map([
        [
          'm1',
          {
            walkMP,
            runMP: Math.ceil(walkMP * 1.5),
            jumpMP: 0,
            movementHeatProfile: 'mek' as const,
          },
        ],
      ]),
      unitId: 'm1',
      to: path.at(-1)!,
      facing: turnTo,
      movementType,
      path,
      diceRoller: dice(first),
    });
  const fell = order(
    session,
    route,
    options.type ?? MovementType.Run,
    [1, 1, 1, 1],
  );
  return { session, fell, order, route, grid };
}

const m1 = (session: IGameSession) => session.currentState.units.m1!;
const heatOf = (session: IGameSession) =>
  declaredMovementHeatForUnit(session.events, 'm1');
const stopOf = (session: IGameSession) =>
  session.events.find(({ type }) => type === GameEventType.MovementInterrupted)!
    .payload as IMovementInterruptedPayload;

describe('a move cut short by a fall', () => {
  it('is a walk when a run had not used more than the walk MP', () => {
    const { fell } = run({ rubbleAt: 1 });

    expect(stopOf(fell)).toMatchObject({
      cause: 'fall',
      mpSpent: 2,
      movementType: MovementType.Walk,
      heatChange: -1,
    });
    expect(m1(fell)).toMatchObject({
      movementThisTurn: MovementType.Walk,
      heat: 0,
    });
    expect(heatOf(fell)).toBe(1);
  });

  it('stays a run when it had used more, and records nothing new', () => {
    const { fell } = run({ rubbleAt: 3, walkMP: 3 });

    expect(stopOf(fell).mpSpent).toBe(4);
    expect(stopOf(fell)).not.toHaveProperty('movementType');
    expect(stopOf(fell)).not.toHaveProperty('heatChange');
    expect(m1(fell).movementThisTurn).toBe(MovementType.Run);
    expect(heatOf(fell)).toBe(2);
  });

  it('is a run when a sprint had not used more than the run MP', () => {
    const { fell } = run({
      rubbleAt: 3,
      walkMP: 3,
      type: MovementType.Sprint,
    });

    expect(stopOf(fell)).toMatchObject({
      mpSpent: 4,
      movementType: MovementType.Run,
      heatChange: -1,
    });
    expect(m1(fell)).toMatchObject({
      movementThisTurn: MovementType.Run,
      heat: 0,
    });
    expect(m1(fell).sprintedThisTurn).toBeFalsy();
  });

  it('counts the same for the computer and the simulator', () => {
    const { session, grid, route } = run({ rubbleAt: 1 });
    const { facing } = m1(session);
    const movementByUnit = new Map([
      ['m1', { walkMP: 4, runMP: 6, jumpMP: 0 }],
    ]);
    const botPlayer = {
      evaluateRetreat: () => null,
      playMovementPhase: ({ mpSpent }: { readonly mpSpent?: number }) =>
        mpSpent
          ? null
          : {
              type: GameEventType.MovementDeclared,
              payload: {
                unitId: 'm1',
                from: route[0],
                to: route[4],
                facing,
                movementType: MovementType.Run,
                path: route,
                mpUsed: 5,
                heatGenerated: 2,
              },
            },
    } as never;
    const failing = () => {
      const queue = [1, 1, 1, 1];
      return () => queue.shift() ?? 6;
    };

    const live = executeAuthoritativeAIMovement({
      session,
      grid,
      movementByUnit,
      unitId: 'm1',
      unit: m1(session),
      capability: movementByUnit.get('m1')!,
      botPlayer,
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: failing(),
    });
    const events: IGameEvent[] = [];
    const simulated = runMovementUnitTurn({
      currentState: session.currentState,
      unitId: 'm1',
      botPlayer,
      grid,
      events,
      gameId: session.id,
      movementCapabilitiesByUnit: movementByUnit,
      d6Roller: failing(),
    });

    expect(m1(live).movementThisTurn).toBe(MovementType.Walk);
    expect(simulated.units.m1!.movementThisTurn).toBe(MovementType.Walk);
    expect(heatOf(live)).toBe(1);
    expect(declaredMovementHeatForUnit(events, 'm1')).toBe(1);
  });

  it('takes no heat off a QuadVee on its tracks, which makes none', () => {
    const { session } = run({ rubbleAt: 1 });
    const pricing = {
      unit: { ...m1(session), conversionMode: 'tracked' as const },
      capability: {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementHeatProfile: 'mek' as const,
        unitHeightProfile: { kind: 'quadvee' as const, standingHeight: 1 },
      },
    };

    // MegaMek 48fcb2f64 QuadVee.java:321-334.
    expect(
      countedWhenStopped(
        { movementType: MovementType.Run, mpUsed: 6 },
        { mpSpent: 2, hexesMoved: 1 },
        pricing,
      ),
    ).toEqual({ movementType: MovementType.Walk });
  });

  // MegaMek 48fcb2f64 MoveStep.java:2307-2328.
  it.each([
    ['only roads', 6, 5, MovementType.Walk],
    ['only roads, but more than the bonus gives', 7, 6, undefined],
    ['a road that ended on the way', 4, 5, undefined],
    ['no road', 0, 5, undefined],
  ])(
    'gives a vehicle that entered %s its road bonus or not',
    (_ground, roadHexes, stopsAfter, movementType) => {
      const { session } = run({ rubbleAt: 1 });
      const path = Array.from({ length: 8 }, (_, q) => ({ q, r: 0 }));
      const ROAD = JSON.stringify([{ type: TerrainType.Road, level: 1 }]);
      const hexes = new Map<string, IHex>(
        path.map((coord) => [
          `${coord.q},0`,
          {
            coord,
            occupantId: null,
            terrain: coord.q <= roadHexes ? ROAD : TerrainType.Clear,
            elevation: 0,
          },
        ]),
      );
      const steps = path.slice(1).map((to, index) => ({
        kind: 'forward' as const,
        index,
        direction: 'forward' as const,
        from: path[index]!,
        to,
        mpCost: 1,
        terrainEntered: hexes.get(`${to.q},0`)!.terrain,
        elevationDelta: 0,
        hexesMoved: 1 as const,
      }));

      const { mpSpent, counted } = walkedTo(
        {
          declared: {
            unitId: 'm1',
            from: path[0]!,
            to: path[7]!,
            facing: 0 as Facing,
            movementType: MovementType.Run,
            path,
            mpUsed: 7,
            heatGenerated: 0,
          },
          fromFacing: 0 as Facing,
          steps,
          grid: { config: { radius: 8 }, hexes },
          d6Roller: () => 6,
          pricing: {
            unit: m1(session),
            capability: {
              walkMP: 4,
              runMP: 6,
              jumpMP: 0,
              movementMode: 'tracked',
              movementHeatProfile: 'none',
            },
          },
        },
        steps[stopsAfter - 1]!,
      );

      expect(mpSpent).toBe(stopsAfter);
      expect(counted.movementType).toBe(movementType);
    },
  );

  it('measures the walk MP with the heat from before the order', () => {
    // At 4 heat it walks 4. The run's own 2 heat would make that 3.
    const { fell } = run({ rubbleAt: 3, heat: 4 });

    expect(stopOf(fell).mpSpent).toBe(4);
    expect(m1(fell).movementThisTurn).toBe(MovementType.Walk);
    expect(heatOf(fell)).toBe(1);
    expect(m1(fell).heat).toBe(4);
  });

  it('becomes a run again when the unit goes on past its walk MP', () => {
    const { fell, order, route } = run({ rubbleAt: 1, walkMP: 6 });

    const on = order(fell, route.slice(1), MovementType.Run);

    expect(m1(on).movementThisTurn).toBe(MovementType.Run);
    expect(heatOf(on)).toBe(2);
  });

  it('replays, is saved whole, and is told as the walk it was', () => {
    const { session, fell } = run({ rubbleAt: 1 });

    expect(deriveState(session.id, fell.events)).toEqual(fell.currentState);
    const saved = JSON.parse(JSON.stringify(stopOf(fell))) as unknown;
    expect(
      new ReplaySchemaRegistry({
        events: COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK,
      }).upcast(GameEventType.MovementInterrupted, 1, saved).payload,
    ).toEqual(saved);
    const declared = fell.events.find(
      ({ type }) => type === GameEventType.MovementDeclared,
    )!;
    expect((declared.payload as IMovementDeclaredPayload).movementType).toBe(
      MovementType.Run,
    );
    expect(movementAsMade(fell.events, declared)).toMatchObject({
      movementType: MovementType.Walk,
      heatGenerated: 1,
    });
  });

  it('leaves a battle saved without the kind as it was', () => {
    const { session, fell } = run({ rubbleAt: 1 });
    const old = fell.events.map((event) => {
      if (event.type === GameEventType.GameCreated) {
        // Its moves added their heat at once.
        const { movementHeatWaits: _waits, ...opening } =
          event.payload as IGameCreatedPayload;
        return { ...event, payload: opening };
      }
      if (event.type !== GameEventType.MovementInterrupted) return event;
      const {
        movementType: _kind,
        heatChange: _heat,
        ...payload
      } = event.payload as IMovementInterruptedPayload;
      return { ...event, payload };
    });

    expect(deriveState(session.id, old).units.m1).toMatchObject({
      movementThisTurn: MovementType.Run,
      heat: 2,
    });
    expect(declaredMovementHeatForUnit(old, 'm1')).toBe(2);
  });
});
