/**
 * A unit that falls during its own move acts again while it has MP left
 * (MegaMek `falls_end_movement` off): player, hosted, computer and saved
 * battles.
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { executeAuthoritativeAIMovement } from '@/engine/aiMovementResolution';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import { COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMovementBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { applyMovementInterrupted } from '@/utils/gameplay/gameState/movementInterrupted';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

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

const WATER = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);

/** d6 results in order, then `rest` for ever. */
const dice = (first: readonly number[], rest = 6) => {
  const queue = [...first];
  return diceRollerFromD6(() => queue.shift() ?? rest);
};

interface IScene {
  readonly capability?: { walkMP: number; runMP: number; jumpMP: number };
  readonly movementType?: MovementType;
  readonly sequencedTurns?: boolean;
  /** Route indexes under shallow water. */
  readonly water?: readonly number[];
}

/** `m1` sets out three hexes ahead and fails its roll in water in the first. */
function scene({
  capability = { walkMP: 6, runMP: 9, jumpMP: 0 },
  movementType = MovementType.Walk,
  sequencedTurns,
  water = [1],
}: IScene = {}) {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [unit('m1', GameSide.Player), unit('opp', GameSide.Opponent)],
    sequencedTurns ? { sequencedTurns } : undefined,
  );
  session = startGame(session, GameSide.Player);
  if (sequencedTurns) {
    session = rollInitiative(session, undefined, () => 4);
    const winner = session.currentState.initiativeWinner!;
    session = chooseFirstMover(session, winner, GameSide.Player);
  }
  session = advancePhase(session);
  const { position, facing } = session.currentState.units.m1;
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  const route = [0, 1, 2, 3, 4].map((i) => ({
    q: position.q + delta.q * i,
    r: position.r + delta.r * i,
  }));
  const hexes = new Map<string, IHex>();
  for (let q = -12; q <= 12; q++) {
    for (let r = -12; r <= 12; r++) {
      const wet = water.some((i) => route[i].q === q && route[i].r === r);
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: wet ? WATER : TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  const grid: IHexGrid = { config: { radius: 12 }, hexes };
  const movementByUnit = new Map([['m1', capability]]);
  const order = (
    from: IGameSession,
    to: number,
    type: MovementType,
    roller = dice([]),
  ) =>
    applyInteractiveSessionMovement({
      session: from,
      grid,
      movementByUnit,
      unitId: 'm1',
      to: route[to],
      // Holding keeps the facing the fall left.
      facing:
        type === MovementType.Stationary
          ? from.currentState.units.m1.facing
          : facing,
      movementType: type,
      ...(to > 1 && from !== session
        ? { path: route.slice(1, to + 1) }
        : to > 1
          ? { path: route.slice(0, to + 1) }
          : {}),
      diceRoller: roller,
    });
  // Each die of the terrain roll reads a pair; 1 + 1 fails in shallow water.
  const fell = order(session, 2, movementType, dice([1, 1, 1, 1]));
  return { session, fell, order, grid, movementByUnit, route, facing };
}

const m1 = (session: IGameSession) => session.currentState.units.m1;
const declarations = (session: IGameSession) =>
  session.events
    .filter((event) => event.type === GameEventType.MovementDeclared)
    .map((event) => event.payload as IMovementDeclaredPayload);
const heatOf = (session: IGameSession) =>
  declaredMovementHeatForUnit(session.events, 'm1');

describe('moving on after a fall', () => {
  it('stands up and walks on with the MP left, counted once', () => {
    const { fell, order } = scene();
    expect(m1(fell).prone).toBe(true);
    expect(m1(fell).lockState).toBe(LockState.Planning);
    expect(m1(fell).movingOnAfterFall).toEqual({ mpSpent: 2, hexesMoved: 1 });

    const stood = order(fell, 2, MovementType.Walk);

    // 2 spent, 2 to stand, 1 for the hex.
    expect(declarations(stood)[1]).toMatchObject({
      mpUsed: 5,
      hexesMoved: 2,
      heatGenerated: 0,
      afterFall: true,
    });
    expect(m1(stood)).toMatchObject({
      prone: false,
      lockState: LockState.Locked,
      hexesMovedThisTurn: 2,
      movementThisTurn: MovementType.Walk,
      heat: m1(fell).heat,
    });
    expect(m1(stood).movingOnAfterFall).toBeUndefined();
    expect(heatOf(stood)).toBe(1);
    expect(deriveState(stood.id, stood.events)).toEqual(stood.currentState);
    const registry = new ReplaySchemaRegistry({
      events: COMBAT_MOVEMENT_BASELINE_SCHEMA_PACK,
    });
    for (const event of stood.events) {
      if (!event.type.startsWith('movement_')) continue;
      const saved = JSON.parse(JSON.stringify(event.payload)) as unknown;
      expect(registry.upcast(event.type, 1, saved).payload).toEqual(saved);
    }
  });

  it('refuses a walk past the MP left and takes it as a run', () => {
    const { fell, order } = scene();

    // 2 spent + 2 to stand + 2 hexes is the whole walk; a third is not.
    const tooFar = order(fell, 4, MovementType.Walk);
    expect(declarations(tooFar)).toHaveLength(1);
    expect(tooFar.events.at(-1)?.type).toBe(GameEventType.MovementInvalid);

    const ran = order(fell, 4, MovementType.Run);
    expect(m1(ran).movementThisTurn).toBe(MovementType.Run);
    expect(m1(ran).hexesMovedThisTurn).toBe(4);
    expect(heatOf(ran)).toBe(2);
  });

  it('ends the move when the unit only holds, keeping the turn so far', () => {
    const { fell, order } = scene();

    const held = order(fell, 1, MovementType.Stationary);

    expect(declarations(held)).toHaveLength(1);
    expect(m1(held)).toMatchObject({
      lockState: LockState.Locked,
      hexesMovedThisTurn: 1,
      movementThisTurn: MovementType.Walk,
    });
  });

  it('ends the move at once when too little MP is left to stand', () => {
    const { fell } = scene({
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      movementType: MovementType.Run,
    });

    expect(fell.events.map((event) => event.type)).toContain(
      GameEventType.MovementInterrupted,
    );
    expect(m1(fell).lockState).toBe(LockState.Locked);
    expect(m1(fell).movingOnAfterFall).toBeUndefined();
  });

  it('counts the whole turn when the unit falls a second time', () => {
    const { fell, order } = scene({ water: [1, 2] });

    // The stand passes, then the walk fails in the second water hex.
    const again = order(fell, 2, MovementType.Walk, dice([6, 6, 1, 1, 1, 1]));

    expect(m1(again).hexesMovedThisTurn).toBe(2);
    expect(m1(again).movingOnAfterFall).toEqual({ mpSpent: 6, hexesMoved: 2 });
    expect(m1(again).lockState).toBe(LockState.Planning);
    expect(heatOf(again)).toBe(1);
  });

  it('lets a failed stand-up be tried again until the MP runs out', () => {
    const { fell, order } = scene();

    const first = order(fell, 1, MovementType.Walk, dice([2, 2]));
    expect(m1(first).prone).toBe(true);
    expect(m1(first).lockState).toBe(LockState.Planning);
    expect(m1(first).movingOnAfterFall).toEqual({ mpSpent: 4, hexesMoved: 1 });

    const second = order(first, 1, MovementType.Walk);
    expect(m1(second).prone).toBe(false);
    expect(declarations(second).at(-1)?.mpUsed).toBe(6);
    expect(m1(second).hexesMovedThisTurn).toBe(1);
  });

  it('offers only what the engine accepts, and no jump', () => {
    const { fell, grid } = scene();
    const capability = { walkMP: 6, runMP: 9, jumpMP: 4 };
    const offered = (type: MovementType) =>
      deriveReachableHexes(m1(fell), type, grid, capability).filter(
        (hex) => hex.reachable,
      );

    expect(Math.max(...offered(MovementType.Walk).map((h) => h.mpCost))).toBe(
      6,
    );
    expect(offered(MovementType.Jump)).toEqual([]);
  });

  it('gives a jump that ends in a fall, or an old record, no further move', () => {
    const { fell } = scene();
    const stopped = {
      unitId: 'm1',
      at: m1(fell).position,
      facing: m1(fell).facing,
      hexesMoved: 1,
      cause: 'fall' as const,
      path: [m1(fell).position],
    };
    const after = (movementThisTurn: MovementType, mpSpent?: number) =>
      applyMovementInterrupted(
        {
          ...fell.currentState,
          units: {
            m1: {
              ...m1(fell),
              movingOnAfterFall: undefined,
              movementThisTurn,
            },
          },
        },
        { ...stopped, mpSpent },
      ).units.m1.movingOnAfterFall;

    expect(after(MovementType.Walk, 2)).toBeDefined();
    expect(after(MovementType.Jump, 2)).toBeUndefined();
    expect(after(MovementType.Walk)).toBeUndefined();
  });

  it('has the computer try to stand with what is left', () => {
    const { fell, grid, movementByUnit } = scene();

    const acted = executeAuthoritativeAIMovement({
      session: fell,
      grid,
      movementByUnit,
      unitId: 'm1',
      unit: m1(fell),
      capability: movementByUnit.get('m1')!,
      botPlayer: undefined as never,
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });

    expect(acted.events.map((event) => event.type)).toContain(
      GameEventType.UnitStood,
    );
    expect(m1(acted)).toMatchObject({
      prone: false,
      lockState: LockState.Locked,
      hexesMovedThisTurn: 1,
    });
    expect(declarations(acted).at(-1)?.mpUsed).toBe(4);
  });

  /** A computer that orders the walk of `scene`, for both battle drivers. */
  const walker = ({ route, facing }: ReturnType<typeof scene>) =>
    ({
      playMovementPhase: () => ({
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'm1',
          from: route[0],
          to: route[2],
          facing,
          movementType: MovementType.Walk,
          path: route.slice(0, 3),
          mpUsed: 3,
          heatGenerated: 1,
        },
      }),
    }) as never;

  it('has the computer stand when its own move falls', () => {
    const made = scene();
    const queue = [1, 1, 1, 1];

    const acted = executeAuthoritativeAIMovement({
      session: made.session,
      grid: made.grid,
      movementByUnit: made.movementByUnit,
      unitId: 'm1',
      unit: m1(made.session),
      capability: made.movementByUnit.get('m1')!,
      botPlayer: walker(made),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => queue.shift() ?? 6,
    });

    expect(m1(acted)).toMatchObject({
      prone: false,
      lockState: LockState.Locked,
      hexesMovedThisTurn: 1,
    });
  });

  it('has the simulator stand a unit that fell on the way', () => {
    const made = scene();
    const queue = [1, 1];
    const events: IGameEvent[] = [];

    const after = runMovementUnitTurn({
      currentState: made.session.currentState,
      unitId: 'm1',
      botPlayer: walker(made),
      grid: made.grid,
      events,
      gameId: made.session.id,
      movementCapabilitiesByUnit: made.movementByUnit,
      d6Roller: () => queue.shift() ?? 6,
    });

    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([GameEventType.UnitFell, GameEventType.UnitStood]),
    );
    expect(after.units.m1).toMatchObject({
      prone: false,
      hexesMovedThisTurn: 1,
    });
    expect(after.units.m1.movingOnAfterFall).toBeUndefined();
  });

  it('shows the other side the cut move at once, and keeps the turn', () => {
    const { fell, order } = scene({ sequencedTurns: true });
    const seenByOpponent = (session: IGameSession) =>
      filterSealedChoices(session, new Set(['opp']))
        .filter((event) => event.type === GameEventType.MovementDeclared)
        .map((event) => (event.payload as IMovementDeclaredPayload).mpUsed);

    expect(m1(fell).lockState).toBe(LockState.Planning);
    expect(() => advancePhase(fell)).toThrow('Unit activations pending');
    expect(seenByOpponent(fell)).toEqual([3]);

    const stood = order(fell, 2, MovementType.Walk);
    expect(seenByOpponent(stood)).toEqual([3, 5]);
    expect(m1(stood).lockState).toBe(LockState.Locked);
  });
});
