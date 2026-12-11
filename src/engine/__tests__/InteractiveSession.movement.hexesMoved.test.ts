/**
 * Lock In writes the hexes entered along the committed path as `hexesMoved`,
 * so turning and terrain MP never count as distance for TMM or charges.
 *
 * Pin: TMM reads `delta_distance` (`Compute.java:3056-3060`), set from the
 * last step's distance (`MovePathHandler.java:1234`, `:3116`), which grows by
 * 1 per hex entered (`MoveStep.java:580`), jumping included (`ForwardStep`
 * compiles while jumping). Turns add no distance (`TurnStep.java:76-80`).
 * Charge damage reads the same `delta_distance` (`ChargeAttackAction.java:520`).
 */
import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateChargeDamageToTarget } from '@/utils/gameplay/physicalAttacks/damage';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { applyInteractiveSessionMovement } from '../InteractiveSession.actions';

const WATER = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);
const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const MEK: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 3 };

function makeConfig(): IGameConfig {
  return {
    mapRadius: 8,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'unit-player',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'unit-opponent',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function createMovementPhaseSession(): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits());
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return advancePhase(session);
}

function withTerrain(
  grid: IHexGrid,
  terrainByHex: readonly (readonly [IHexCoordinate, string])[],
): IHexGrid {
  const hexes = new Map(grid.hexes);
  for (const [coord, terrain] of terrainByHex) {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Hex at ${key} does not exist in grid`);
    hexes.set(key, { ...existing, terrain });
  }
  return { ...grid, hexes };
}

/** Offsets a relative path from the player unit's start hex. */
function fromStart(
  start: IHexCoordinate,
  offsets: readonly (readonly [number, number])[],
): IHexCoordinate[] {
  return offsets.map(([dq, dr]) => ({ q: start.q + dq, r: start.r + dr }));
}

function latestMovementPayload(
  session: IGameSession,
): IMovementDeclaredPayload {
  const event = [...session.events]
    .reverse()
    .find((entry) => entry.type === GameEventType.MovementDeclared);
  if (!event) throw new Error('MovementDeclared event not found');
  return event.payload as IMovementDeclaredPayload;
}

function commit(input: {
  readonly offsets: readonly (readonly [number, number])[];
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly terrain?: readonly (readonly [readonly [number, number], string])[];
  /** Commit only the destination, as a no-path declaration does. */
  readonly withoutPath?: boolean;
}) {
  const session = createMovementPhaseSession();
  const unit = session.currentState.units['unit-player'];
  expect(unit.facing).toBe(Facing.North);
  const path = fromStart(unit.position, input.offsets);
  const grid = withTerrain(
    createHexGrid({ radius: 8 }),
    (input.terrain ?? []).map(([offset, terrain]) => [
      fromStart(unit.position, [offset])[0],
      terrain,
    ]),
  );
  const next = applyInteractiveSessionMovement({
    session,
    grid,
    movementByUnit: new Map([['unit-player', MEK]]),
    unitId: 'unit-player',
    to: path[path.length - 1],
    facing: input.facing,
    movementType: input.movementType,
    path: input.withoutPath === true ? undefined : path,
  });
  const moved = next.currentState.units['unit-player'];
  const target = buildWeaponAttackTargetToHitState(moved, false);
  return {
    session: next,
    payload: latestMovementPayload(next),
    hexesMovedThisTurn: moved.hexesMovedThisTurn,
    tmm: calculateTMM(target.movementType, target.hexesMoved).value,
  };
}

describe('Lock In records hexes entered, not MP, as hexesMoved', () => {
  it('detour around water: 5 hexes entered, 8 MP, TMM +2 (not +3)', () => {
    const result = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [1, -2],
        [1, -3],
        [1, -4],
        [0, -4],
      ],
      facing: Facing.Northwest,
      movementType: MovementType.Run,
      terrain: [
        [[0, -2], WATER],
        [[0, -3], WATER],
      ],
    });

    expect(result.payload).toMatchObject({ mpUsed: 8, hexesMoved: 5 });
    expect(result.hexesMovedThisTurn).toBe(5);
    expect(result.tmm).toBe(2);
  });

  it('clear terrain with a 2-hexside turn: 3 hexes, 5 MP, TMM +1 (not +2)', () => {
    const result = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [0, -2],
        [1, -2],
      ],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
    });

    expect(result.payload).toMatchObject({ mpUsed: 5, hexesMoved: 3 });
    expect(result.hexesMovedThisTurn).toBe(3);
    expect(result.tmm).toBe(1);
  });

  it('woods with turns: 1 hex entered for 4 MP counts as 1 hex, TMM 0', () => {
    // Southeast into light woods: 2 turns + 2 woods MP; main counted 2 (MP).
    const result = commit({
      offsets: [
        [0, 0],
        [1, 0],
      ],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      terrain: [[[1, 0], LIGHT_WOODS]],
    });

    expect(result.payload).toMatchObject({ mpUsed: 4, hexesMoved: 1 });
    expect(result.hexesMovedThisTurn).toBe(1);
    expect(result.tmm).toBe(0);
  });

  it('a facing change in place enters no hex', () => {
    const result = commit({
      offsets: [[0, 0]],
      facing: Facing.South,
      movementType: MovementType.Walk,
    });

    expect(result.payload).toMatchObject({ mpUsed: 3, hexesMoved: 0 });
    expect(result.hexesMovedThisTurn).toBe(0);
  });

  it('a jump counts the hexes it enters (unchanged: jump MP is distance)', () => {
    const result = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [0, -2],
        [0, -3],
      ],
      facing: Facing.South,
      movementType: MovementType.Jump,
    });

    expect(result.payload).toMatchObject({ mpUsed: 3, hexesMoved: 3 });
    expect(result.hexesMovedThisTurn).toBe(3);
    expect(result.tmm).toBe(2);
  });

  it('a jump declared without a path counts every hex to its landing hex', () => {
    const result = commit({
      offsets: [
        [0, 0],
        [0, -3],
      ],
      facing: Facing.North,
      movementType: MovementType.Jump,
      withoutPath: true,
    });

    expect(result.payload).toMatchObject({ mpUsed: 3, hexesMoved: 3 });
    expect(result.hexesMovedThisTurn).toBe(3);
  });

  it('re-entering a hex counts each entry (MoveStep.java:580)', () => {
    // N, N, then back South into the hex already entered: 3 entries, 2 hexes.
    const result = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [0, -2],
        [0, -1],
      ],
      facing: Facing.South,
      movementType: MovementType.Run,
    });

    expect(result.payload).toMatchObject({ mpUsed: 6, hexesMoved: 3 });
    expect(result.hexesMovedThisTurn).toBe(3);
  });

  it('charge damage reads hexes entered: 3 hexes after turning, not 5 MP', () => {
    const result = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [0, -2],
        [1, -2],
      ],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
    });

    // 50 tons: ceil(50 / 10) x (hexesMoved - 1) = 5 x 2 (the readers pass
    // hexesMovedThisTurn unchanged: PhysicalAttackPanel.commit.ts:103,
    // eligibilityBaseInput.ts:233, useGameplayStore.physicalAttackPlan.ts:169).
    expect(
      calculateChargeDamageToTarget({
        attackerTonnage: 50,
        pilotingSkill: 5,
        componentDamage: {
          engineHits: 0,
          gyroHits: 0,
          sensorHits: 0,
          lifeSupport: 0,
          cockpitHit: false,
          actuators: {},
          weaponsDestroyed: [],
          heatSinksDestroyed: 0,
          jumpJetsDestroyed: 0,
        },
        attackType: 'charge',
        hexesMoved: result.hexesMovedThisTurn,
      }),
    ).toBe(10);
  });
});

describe('replay keeps each recorded hexesMovedThisTurn (D-8)', () => {
  it('a new event with hexesMoved replays to the recorded hexes', () => {
    const { session } = commit({
      offsets: [
        [0, 0],
        [0, -1],
        [0, -2],
        [1, -2],
      ],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
    });

    const hydrated = hydrateGameSessionFromEvents(
      session.id,
      JSON.parse(JSON.stringify(session.events)),
    );
    expect(hydrated.currentState).toEqual(session.currentState);
    expect(hydrated.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      3,
    );
  });

  it('an old event without hexesMoved still folds hexesMovedThisTurn = mpUsed', () => {
    let session = createMovementPhaseSession();
    const unit = session.currentState.units['unit-player'];
    const path = fromStart(unit.position, [
      [0, 0],
      [0, -1],
      [0, -2],
      [1, -2],
    ]);
    // Exactly what Lock In wrote before this change: no hexesMoved field.
    session = declareMovement(
      session,
      'unit-player',
      unit.position,
      path[path.length - 1],
      Facing.Southeast,
      MovementType.Walk,
      5,
      1,
      path,
    );
    const payload = latestMovementPayload(session);
    expect('hexesMoved' in payload).toBe(false);

    const hydrated = hydrateGameSessionFromEvents(
      session.id,
      JSON.parse(JSON.stringify(session.events)),
    );
    expect(hydrated.currentState).toEqual(session.currentState);
    expect(hydrated.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      5,
    );
  });
});
