/**
 * `forecastMovementChecks` is the pre-lock projection of the movement checks
 * the commit path (`buildInteractiveMovementTerrainEvents`) queues. Both read
 * one planner, so every forecast row matches a committed PSRTriggered or
 * UnitStuck event in order, and the projection writes and rolls nothing.
 *
 * Sequenced-turn battles (producer 4) also treat a paved road like pavement
 * for the running-and-turning skid. Pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `megamek/src/megamek/common/units/Entity.java:9493-9527` (`checkSkid`
 *   reads `prevStep.isPavementStep()`)
 * - `megamek/src/megamek/common/moves/MoveStep.java:1122-1127` (a step ending
 *   in a hex where `Hex.hasPavement()` is a pavement step)
 * - `megamek/src/megamek/common/Hex.java:528-545` (`hasPavement` includes a
 *   paved road; dirt 3 and gravel 4 roads are not paved)
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  buildInteractiveMovementTerrainEvents,
  forecastMovementChecks,
  type IInteractiveMovementTerrainInput,
} from '@/utils/gameplay/gameSessionMovementTerrain';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { coordToKey } from '@/utils/gameplay/hexMath';

const ROAD = TerrainType.Road;
const DIRT_ROAD = JSON.stringify([{ type: TerrainType.Road, level: 3 }]);
const GRAVEL_ROAD = JSON.stringify([{ type: TerrainType.Road, level: 4 }]);
const WATER_1 = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const CAPABILITY: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 4 };

function makeGrid(terrain: Readonly<Record<string, string>> = {}): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[key] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

function step(origin: IHexCoordinate, direction: Facing): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[direction];
  return { q: origin.q + delta.q, r: origin.r + delta.r };
}

function turnRight(facing: Facing): Facing {
  return ((facing + 1) % 6) as Facing;
}

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

function sessionAtMovement(sequencedTurns: boolean): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player), makeUnit('opp', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  // Producer 4 is recorded at launch; the planners read only this flag.
  return sequencedTurns
    ? {
        ...session,
        currentState: { ...session.currentState, sequencedTurns: true },
      }
    : session;
}

interface IRoute {
  readonly path: readonly IHexCoordinate[];
  readonly facing: Facing;
  readonly turnHex: IHexCoordinate;
}

/** Run one hex, turn right on it, run one more hex. */
function runTurnRun(mover: IUnitGameState): IRoute {
  const a = step(mover.position, mover.facing);
  const b = step(a, turnRight(mover.facing));
  return {
    path: [mover.position, a, b],
    facing: turnRight(mover.facing),
    turnHex: a,
  };
}

/** Run one hex and end the move by turning right on it. */
function runThenFinalTurn(mover: IUnitGameState): IRoute {
  const a = step(mover.position, mover.facing);
  return {
    path: [mover.position, a],
    facing: turnRight(mover.facing),
    turnHex: a,
  };
}

function input(
  session: IGameSession,
  route: IRoute,
  grid: IHexGrid,
  options: {
    readonly movementType?: MovementType;
    readonly mover?: IUnitGameState;
    readonly mpUsed?: number;
  } = {},
): IInteractiveMovementTerrainInput {
  const mover = options.mover ?? session.currentState.units.m1;
  const declared: IMovementDeclaredPayload = {
    unitId: 'm1',
    from: route.path[0],
    to: route.path[route.path.length - 1],
    facing: route.facing,
    movementType: options.movementType ?? MovementType.Run,
    mpUsed: options.mpUsed ?? route.path.length,
    heatGenerated: 2,
    path: route.path,
  };
  return {
    grid,
    declared,
    fromFacing: mover.facing,
    mover: { ...mover, position: declared.to, facing: declared.facing },
    capability: CAPABILITY,
  };
}

function committedChecks(
  session: IGameSession,
  movement: IInteractiveMovementTerrainInput,
) {
  return buildInteractiveMovementTerrainEvents(
    session,
    movement,
    session.events.length,
  ).map((event: IGameEvent) => {
    const payload = event.payload as IPSRTriggeredPayload;
    return {
      type: event.type,
      reason: payload.reason,
      reasonCode: payload.reasonCode,
      additionalModifier: payload.additionalModifier ?? 0,
    };
  });
}

describe('forecastMovementChecks', () => {
  it('forecasts a producer-4 skid when a running Mek turns on a paved road, and commit queues the same check', () => {
    const session = sessionAtMovement(true);
    const route = runTurnRun(session.currentState.units.m1);
    const grid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });
    const movement = input(session, route, grid);

    const forecast = forecastMovementChecks(session, movement);

    expect(forecast).toEqual([
      {
        reason: 'Skidding',
        reasonCode: PSRTrigger.Skidding,
        hex: route.turnHex,
        step: 1,
        // Piloting 5, one hex moved before the skid: modifier -1.
        targetNumber: 4,
        additionalModifier: -1,
      },
    ]);
    expect(committedChecks(session, movement)).toEqual([
      {
        type: GameEventType.PSRTriggered,
        reason: 'Skidding',
        reasonCode: PSRTrigger.Skidding,
        additionalModifier: -1,
      },
    ]);
  });

  it('forecasts the producer-4 road skid for the final-facing turn too', () => {
    const session = sessionAtMovement(true);
    const route = runThenFinalTurn(session.currentState.units.m1);
    const grid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });

    const forecast = forecastMovementChecks(
      session,
      input(session, route, grid),
    );

    expect(
      forecast.map(({ reasonCode, hex, step: n }) => ({
        reasonCode,
        hex,
        step: n,
      })),
    ).toEqual([
      { reasonCode: PSRTrigger.Skidding, hex: route.turnHex, step: 1 },
    ]);
  });

  it('keeps producers 1-3 unchanged: no road skid, pavement still skids', () => {
    const session = sessionAtMovement(false);
    const route = runTurnRun(session.currentState.units.m1);
    const roadGrid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });
    const pavementGrid = makeGrid({
      [coordToKey(route.turnHex)]: TerrainType.Pavement,
    });

    expect(
      forecastMovementChecks(session, input(session, route, roadGrid)),
    ).toEqual([]);
    expect(committedChecks(session, input(session, route, roadGrid))).toEqual(
      [],
    );
    expect(
      forecastMovementChecks(session, input(session, route, pavementGrid)).map(
        (check) => check.reasonCode,
      ),
    ).toEqual([PSRTrigger.Skidding]);
  });

  it('does not treat dirt or gravel roads as pavement, nor walking turns', () => {
    const session = sessionAtMovement(true);
    const route = runTurnRun(session.currentState.units.m1);
    for (const tag of [DIRT_ROAD, GRAVEL_ROAD]) {
      const grid = makeGrid({ [coordToKey(route.turnHex)]: tag });
      expect(
        forecastMovementChecks(session, input(session, route, grid)),
      ).toEqual([]);
    }
    const roadGrid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });
    expect(
      forecastMovementChecks(
        session,
        input(session, route, roadGrid, { movementType: MovementType.Walk }),
      ),
    ).toEqual([]);
  });

  it('forecasts damaged running, water and rubble in commit order with calculator target numbers', () => {
    const session = sessionAtMovement(false);
    const base = session.currentState.units.m1;
    const a = step(base.position, base.facing);
    const b = step(a, base.facing);
    const route: IRoute = {
      path: [base.position, a, b],
      facing: base.facing,
      turnHex: a,
    };
    const grid = makeGrid({
      [coordToKey(a)]: WATER_1,
      [coordToKey(b)]: TerrainType.Rubble,
    });
    const mover: IUnitGameState = {
      ...base,
      componentDamage: {
        ...(base.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
        gyroHits: 1,
      },
    };
    const movement = input(session, route, grid, { mover, mpUsed: 4 });

    const forecast = forecastMovementChecks(session, movement);

    // Piloting 5 + damaged gyro 3; entering depth-1 water is -1.
    expect(forecast).toEqual([
      expect.objectContaining({
        reasonCode: PSRTrigger.RunningDamagedGyro,
        hex: b,
        step: 1,
        targetNumber: 8,
        additionalModifier: 0,
      }),
      expect.objectContaining({
        reasonCode: PSRTrigger.EnteringWater,
        hex: a,
        step: 0,
        targetNumber: 7,
        additionalModifier: -1,
      }),
      expect.objectContaining({
        reasonCode: PSRTrigger.EnteringRubble,
        hex: b,
        step: 1,
        targetNumber: 8,
        additionalModifier: 0,
      }),
    ]);
    expect(
      committedChecks(session, movement).map((event) => event.reasonCode),
    ).toEqual(forecast.map((check) => check.reasonCode));
  });

  it('omits the target number when the check cannot be rolled: destroyed gyro', () => {
    const session = sessionAtMovement(true);
    const base = session.currentState.units.m1;
    const route = runTurnRun(base);
    const grid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });
    const mover: IUnitGameState = {
      ...base,
      componentDamage: {
        ...(base.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
        gyroHits: 2,
      },
    };

    const forecast = forecastMovementChecks(
      session,
      input(session, route, grid, { mover }),
    );

    expect(forecast.length).toBeGreaterThan(0);
    for (const check of forecast)
      expect(check).not.toHaveProperty('targetNumber');
  });

  it('forecasts a jump into bog-down terrain as a stuck check without a roll', () => {
    const session = sessionAtMovement(true);
    const base = session.currentState.units.m1;
    const landing = step(step(base.position, base.facing), base.facing);
    const grid = makeGrid({ [coordToKey(landing)]: TerrainType.Swamp });
    const route: IRoute = {
      path: [base.position, landing],
      facing: base.facing,
      turnHex: landing,
    };

    const forecast = forecastMovementChecks(
      session,
      input(session, route, grid, {
        movementType: MovementType.Jump,
        mpUsed: 2,
      }),
    );

    expect(forecast).toEqual([
      {
        reason: 'Jumped into bog-down terrain',
        reasonCode: PSRTrigger.SwampBogDown,
        hex: landing,
        step: 0,
        additionalModifier: 0,
      },
    ]);
  });

  it('writes nothing and leaves the session untouched', () => {
    const session = sessionAtMovement(true);
    const route = runTurnRun(session.currentState.units.m1);
    const grid = makeGrid({ [coordToKey(route.turnHex)]: ROAD });
    const before = JSON.stringify({
      events: session.events,
      state: session.currentState,
    });

    forecastMovementChecks(session, input(session, route, grid));

    expect(
      JSON.stringify({ events: session.events, state: session.currentState }),
    ).toBe(before);
  });
});
