/**
 * Focused tests for pending conversion & altitude-control MP reserves in
 * authoritative engine AI movement planning & resolution
 * (`aiMovementPlanning.ts`, `aiMovementResolution.ts`).
 *
 * Verifies:
 * 1. `planAuthoritativeAIMovement` enforces `pendingConversion` and
 *    `pendingAltitudeControl` MP reserves via the shared commit-context owner
 *    without double-charging, matching `validateCommittedMovement`.
 * 2. `executeAuthoritativeAIMovement` rejects over-budget moves, commits
 *    exact-budget moves with distinct conversion/altitude-control event
 *    metadata, clears consumed pending reserves, and preserves terrain PSR
 *    decomposition and ordinary/Stationary behavior.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadVee.java:412-429` (`conversionCost`)
 * - `megamek/src/megamek/common/moves/ConvertModeStep.java:61-67` (`CONVERT_MODE` MP)
 * - `megamek/src/megamek/common/moves/MovePath.java:275-277` (converting QuadVee cannot shift)
 * - `megamek/src/megamek/common/moves/UpStep.java:61-84` & `DownStep.java:61-80` (altitude control MP)
 * - `megamek/src/megamek/common/moves/MoveStep.java:899,1195-1197,2750-2753` (cumulative `mpUsed` vs allowance)
 */

import { describe, expect, it } from '@jest/globals';

import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type {
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createFacingChangedEvent,
  createRuntimeMovementStateChangedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';

import {
  declaredAIMovementPath,
  planAuthoritativeAIMovement,
} from '../aiMovementPlanning';
import { executeAuthoritativeAIMovement } from '../aiMovementResolution';

const QUADVEE_PROFILE = { kind: 'quadvee' as const, standingHeight: 1 };

function offsetHex(
  origin: IHexCoordinate,
  facing: Facing,
  steps = 1,
): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  return { q: origin.q + delta.q * steps, r: origin.r + delta.r * steps };
}

function advanceToNextMovementPhase(session: IGameSession): IGameSession {
  let current = session;
  for (let i = 0; i < 6; i++) {
    if (current.currentState.phase === GamePhase.Initiative) {
      current = rollInitiative(current, GameSide.Player, () => 6);
    }
    current = advancePhase(current);
    if (current.currentState.phase === GamePhase.Movement) {
      return current;
    }
  }
  throw new Error(`Unexpected phase: ${current.currentState.phase}`);
}

function makeSession(
  options: {
    readonly unitOverrides?: Partial<IGameUnit>;
    readonly hullDown?: boolean;
    readonly prone?: boolean;
    readonly runtimePatches?: readonly Parameters<
      typeof createRuntimeMovementStateChangedEvent
    >[4][];
  } = {},
): IGameSession {
  const units: readonly IGameUnit[] = [
    {
      id: 'unit-player',
      name: 'Test Unit',
      side: GameSide.Player,
      unitRef: 'test-unit',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
      ...options.unitOverrides,
    },
    {
      id: 'unit-opponent',
      name: 'Opponent',
      side: GameSide.Opponent,
      unitRef: 'opponent-unit',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
  let session = createGameSession(
    {
      mapRadius: 7,
      turnLimit: 20,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session);
  session = appendEvent(
    session,
    createFacingChangedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'unit-player',
      { facing: Facing.North, secondaryFacing: Facing.North },
    ),
  );

  if (options.hullDown) {
    const pos = session.currentState.units['unit-player'].position;
    session = declareMovement(
      session,
      'unit-player',
      pos,
      pos,
      Facing.North,
      MovementType.Walk,
      2,
      0,
      [pos],
      { hullDownEntryAttempt: true },
    );
    session = lockMovement(session, 'unit-player');
    session = lockMovement(session, 'unit-opponent');
    session = advanceToNextMovementPhase(session);
  }

  if (options.prone) {
    session = appendEvent(
      session,
      createUnitFellEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'unit-player',
        0,
        Facing.North,
        0,
      ),
    );
  }

  for (const patch of options.runtimePatches ?? []) {
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'unit-player',
        patch,
      ),
    );
  }

  return session;
}

function scriptedMoveEvent(
  unit: IUnitGameState,
  to: IHexCoordinate,
  facing: Facing,
  movementType: MovementType,
): IMovementEvent {
  return {
    type: GameEventType.MovementDeclared,
    payload: {
      unitId: unit.id,
      from: unit.position,
      to,
      facing,
      movementType,
      mpUsed: 1,
      heatGenerated: 1,
    },
  };
}

function scriptedBot(moveEvent: IMovementEvent | null): IAIPlayer {
  return {
    playMovementPhase: () => moveEvent,
  } as unknown as IAIPlayer;
}

function movementDeclaredForCurrentTurn(
  session: IGameSession,
): readonly IMovementDeclaredPayload[] {
  const turn = session.currentState.turn;
  return session.events
    .filter(
      (event) =>
        event.type === GameEventType.MovementDeclared &&
        event.turn === turn &&
        event.actorId === 'unit-player',
    )
    .map((event) => event.payload as IMovementDeclaredPayload);
}

describe('Engine AI movement planning & resolution pending conversion reserves', () => {
  const grid = createHexGrid({ radius: 7 });

  it('rejects over-budget converting QuadVee move at 5 MP > Walk 4 in agreement with validateCommittedMovement', () => {
    const session = makeSession({
      unitOverrides: {
        unitType: UnitType.BATTLEMECH,
        isQuad: true,
        abilities: ['maneuvering_ace'],
      },
      runtimePatches: [
        {
          source: 'conversion_action',
          conversionMode: 'mek',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
      ],
    });
    const unit = session.currentState.units['unit-player'];
    const ne1 = offsetHex(unit.position, Facing.Northeast);
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const moveEvent = scriptedMoveEvent(
      unit,
      ne1,
      Facing.North,
      MovementType.Walk,
    );

    const interactive = validateCommittedMovement({
      grid,
      unit,
      to: ne1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability,
    });
    const planned = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent,
      capability,
    });

    expect(interactive.valid).toBe(false);
    expect(interactive.mpCost).toBe(5);
    expect(planned.valid).toBe(false);
    expect(planned.mpCost).toBe(5);

    const after = executeAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      capability,
      botPlayer: scriptedBot(moveEvent),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    expect(movementDeclaredForCurrentTurn(after)).toEqual([]);
    expect(after.currentState.units['unit-player'].lockState).toBe(
      LockState.Locked,
    );
  });

  it('commits exact-budget converting QuadVee move, stamps conversion metadata, and clears pending conversion', () => {
    const session = makeSession({
      unitOverrides: {
        unitType: UnitType.BATTLEMECH,
        isQuad: true,
        abilities: ['maneuvering_ace'],
      },
      runtimePatches: [
        {
          source: 'conversion_action',
          conversionMode: 'mek',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
      ],
    });
    const unit = session.currentState.units['unit-player'];
    const ne1 = offsetHex(unit.position, Facing.Northeast);
    const capability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      unitHeightProfile: QUADVEE_PROFILE,
      mekLegProfile: 'quad',
    };
    const moveEvent = scriptedMoveEvent(
      unit,
      ne1,
      Facing.North,
      MovementType.Walk,
    );

    const planned = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent,
      capability,
    });
    expect(planned.valid).toBe(true);
    expect(planned.mpCost).toBe(5);

    const after = executeAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      capability,
      botPlayer: scriptedBot(moveEvent),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [declared] = movementDeclaredForCurrentTurn(after);
    expect(declared).toMatchObject({
      to: ne1,
      facing: Facing.North,
      mpUsed: 5,
      hexesMoved: 1,
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
    expect('altitudeControlStepCount' in declared).toBe(false);
    expect('altitudeControlMpCost' in declared).toBe(false);
    expect(after.currentState.units['unit-player']).not.toHaveProperty(
      'pendingConversionStepCount',
    );
    expect(after.currentState.units['unit-player']).not.toHaveProperty(
      'pendingConversionMpCost',
    );
  });

  it('preserves zero-MP conversion steps without adding MP cost', () => {
    const session = makeSession({
      runtimePatches: [
        {
          source: 'conversion_action',
          conversionMode: 'mek',
          conversionStepCount: 2,
          conversionMpCost: 0,
        },
      ],
    });
    const unit = session.currentState.units['unit-player'];
    const n1 = offsetHex(unit.position, Facing.North);
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const moveEvent = scriptedMoveEvent(
      unit,
      n1,
      Facing.North,
      MovementType.Walk,
    );

    const after = executeAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      capability,
      botPlayer: scriptedBot(moveEvent),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [declared] = movementDeclaredForCurrentTurn(after);
    expect(declared).toMatchObject({
      to: n1,
      mpUsed: 1,
      conversionStepCount: 2,
      conversionMpCost: 0,
    });
  });
});

describe('Engine AI movement planning & resolution pending altitude-control reserves', () => {
  const grid = createHexGrid({ radius: 7 });

  it('enforces exact-budget WiGE altitude-control reserves distinctly from conversion reserves', () => {
    const session = makeSession({
      runtimePatches: [
        {
          source: 'altitude_control_action',
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      ],
    });
    const unit = session.currentState.units['unit-player'];
    const n2 = offsetHex(unit.position, Facing.North, 2);
    const n3 = offsetHex(unit.position, Facing.North, 3);
    const capability: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'wige',
      movementHeatProfile: 'none',
    };

    const exactMove = scriptedMoveEvent(
      unit,
      n2,
      Facing.North,
      MovementType.Walk,
    );
    const exactPlan = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent: exactMove,
      capability,
    });
    expect(exactPlan.valid).toBe(true);
    expect(exactPlan.mpCost).toBe(3);

    const overMove = scriptedMoveEvent(
      unit,
      n3,
      Facing.North,
      MovementType.Walk,
    );
    const overPlan = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent: overMove,
      capability,
    });
    expect(overPlan.valid).toBe(false);
    expect(overPlan.mpCost).toBe(4);

    const after = executeAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      capability,
      botPlayer: scriptedBot(exactMove),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [declared] = movementDeclaredForCurrentTurn(after);
    expect(declared).toMatchObject({
      to: n2,
      mpUsed: 3,
      hexesMoved: 2,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect('conversionStepCount' in declared).toBe(false);
    expect('conversionMpCost' in declared).toBe(false);
    expect(after.currentState.units['unit-player']).not.toHaveProperty(
      'pendingAltitudeControlStepCount',
    );
    expect(after.currentState.units['unit-player']).not.toHaveProperty(
      'pendingAltitudeControlMpCost',
    );
  });

  it('handles lateral shift + terrain PSR and Jump with pending altitude-control reserve', () => {
    const session = makeSession({
      unitOverrides: { abilities: ['maneuvering_ace'] },
      runtimePatches: [
        {
          source: 'altitude_control_action',
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      ],
    });
    const unit = session.currentState.units['unit-player'];
    const ne1 = offsetHex(unit.position, Facing.Northeast);
    const rubbleHexes = new Map(grid.hexes);
    const ne1Hex = rubbleHexes.get(coordToKey(ne1))!;
    rubbleHexes.set(coordToKey(ne1), { ...ne1Hex, terrain: 'rubble' });
    const rubbleGrid: IHexGrid = { ...grid, hexes: rubbleHexes };

    // Walk 4: 1 altitude + (2 rubble entry + 1 MA biped surcharge) = 4 MP exact!
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 3 };
    const lateralMove = scriptedMoveEvent(
      unit,
      ne1,
      Facing.North,
      MovementType.Walk,
    );
    const lateralPlan = planAuthoritativeAIMovement({
      session,
      grid: rubbleGrid,
      unitId: unit.id,
      unit,
      moveEvent: lateralMove,
      capability: walk4,
    });
    expect(lateralPlan.valid).toBe(true);
    expect(lateralPlan.mpCost).toBe(4);
    expect(
      declaredAIMovementPath(
        {
          session,
          grid: rubbleGrid,
          unitId: unit.id,
          unit,
          moveEvent: lateralMove,
          capability: walk4,
        },
        lateralPlan,
      ),
    ).toEqual([unit.position, ne1]);

    const afterLateral = executeAuthoritativeAIMovement({
      session,
      grid: rubbleGrid,
      unitId: unit.id,
      unit,
      capability: walk4,
      botPlayer: scriptedBot(lateralMove),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [declared] = movementDeclaredForCurrentTurn(afterLateral);
    expect(declared).toMatchObject({
      to: ne1,
      mpUsed: 4,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    // Rubble entry on lateral shift triggers PSR at movement-step:0 (not movement-step:1).
    const rubblePsr = afterLateral.events.find(
      (event) => event.type === GameEventType.PSRTriggered,
    );
    expect(rubblePsr?.payload).toMatchObject({
      reasonCode: 'entering_rubble',
      triggerSource: 'movement-step:0',
    });

    // Jump 3 with 1-MP altitude control: 2-hex Jump accepted at 3 MP; 3-hex Jump rejected at 4 MP.
    const n2 = offsetHex(unit.position, Facing.North, 2);
    const n3 = offsetHex(unit.position, Facing.North, 3);
    const jump2 = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent: scriptedMoveEvent(unit, n2, Facing.North, MovementType.Jump),
      capability: walk4,
    });
    expect(jump2.valid).toBe(true);
    expect(jump2.mpCost).toBe(3);

    const jump3 = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      moveEvent: scriptedMoveEvent(unit, n3, Facing.North, MovementType.Jump),
      capability: walk4,
    });
    expect(jump3.valid).toBe(false);
    expect(jump3.mpCost).toBe(4);
  });
});

describe('Engine AI movement planning & resolution no double-charge, Stationary, and ordinary controls', () => {
  const grid = createHexGrid({ radius: 7 });

  it('charges hull-down exit + altitude control and prone stand-up + altitude control once each without double charging', () => {
    const hullDownSession = makeSession({
      hullDown: true,
      runtimePatches: [
        {
          source: 'altitude_control_action',
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      ],
    });
    const hdUnit = hullDownSession.currentState.units['unit-player'];
    const s1 = offsetHex(hdUnit.position, Facing.South);
    const hdMove = scriptedMoveEvent(
      hdUnit,
      s1,
      Facing.South,
      MovementType.Walk,
    );

    // 2 hull-down exit + 1 altitude control + 0 free initial turn + 1 entry = 4 MP exact.
    const hdExact = planAuthoritativeAIMovement({
      session: hullDownSession,
      grid,
      unitId: hdUnit.id,
      unit: hdUnit,
      moveEvent: hdMove,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });
    expect(hdExact.valid).toBe(true);
    expect(hdExact.mpCost).toBe(4);

    const hdOver = planAuthoritativeAIMovement({
      session: hullDownSession,
      grid,
      unitId: hdUnit.id,
      unit: hdUnit,
      moveEvent: hdMove,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
    });
    expect(hdOver.valid).toBe(false);
    expect(hdOver.mpCost).toBe(4);

    // Prone Mek (2 stand-up + 1 altitude + 0 free initial turn + 1 entry = 4 MP exact).
    const proneSession = makeSession({
      prone: true,
      runtimePatches: [
        {
          source: 'altitude_control_action',
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      ],
    });
    const proneUnit = proneSession.currentState.units['unit-player'];
    const proneS1 = offsetHex(proneUnit.position, Facing.South);
    const proneMove = scriptedMoveEvent(
      proneUnit,
      proneS1,
      Facing.South,
      MovementType.Walk,
    );

    const proneAfter = executeAuthoritativeAIMovement({
      session: proneSession,
      grid,
      unitId: proneUnit.id,
      unit: proneUnit,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      botPlayer: scriptedBot(proneMove),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [proneDeclared] = movementDeclaredForCurrentTurn(proneAfter);
    expect(proneDeclared).toMatchObject({
      to: proneS1,
      mpUsed: 4,
      standUpAttempt: true,
      standUpSucceeded: true,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
  });

  it('charges combined conversion + altitude control once, allows Stationary at 0 MP, and keeps ordinary moves clean', () => {
    const combinedSession = makeSession({
      runtimePatches: [
        {
          source: 'conversion_action',
          conversionMode: 'mek',
          conversionStepCount: 1,
          conversionMpCost: 2,
        },
        {
          source: 'altitude_control_action',
          altitudeControlStepCount: 1,
          altitudeControlMpCost: 1,
        },
      ],
    });
    const combinedUnit = combinedSession.currentState.units['unit-player'];
    const n1 = offsetHex(combinedUnit.position, Facing.North);
    const n2 = offsetHex(combinedUnit.position, Facing.North, 2);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    const exact = executeAuthoritativeAIMovement({
      session: combinedSession,
      grid,
      unitId: combinedUnit.id,
      unit: combinedUnit,
      capability: walk4,
      botPlayer: scriptedBot(
        scriptedMoveEvent(combinedUnit, n1, Facing.North, MovementType.Walk),
      ),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [combinedDeclared] = movementDeclaredForCurrentTurn(exact);
    expect(combinedDeclared).toMatchObject({
      to: n1,
      mpUsed: 4,
      conversionStepCount: 1,
      conversionMpCost: 2,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });
    expect(exact.currentState.units['unit-player']).not.toHaveProperty(
      'pendingConversionMpCost',
    );
    expect(exact.currentState.units['unit-player']).not.toHaveProperty(
      'pendingAltitudeControlMpCost',
    );

    const over = planAuthoritativeAIMovement({
      session: combinedSession,
      grid,
      unitId: combinedUnit.id,
      unit: combinedUnit,
      moveEvent: scriptedMoveEvent(
        combinedUnit,
        n2,
        Facing.North,
        MovementType.Walk,
      ),
      capability: walk4,
    });
    expect(over.valid).toBe(false);
    expect(over.mpCost).toBe(5);

    // Stationary with pending reserves: 0 MP, stamps reserve metadata, clears pending reserves.
    const stationaryAfter = executeAuthoritativeAIMovement({
      session: combinedSession,
      grid,
      unitId: combinedUnit.id,
      unit: combinedUnit,
      capability: walk4,
      botPlayer: scriptedBot(
        scriptedMoveEvent(
          combinedUnit,
          combinedUnit.position,
          Facing.North,
          MovementType.Stationary,
        ),
      ),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [stationaryDeclared] =
      movementDeclaredForCurrentTurn(stationaryAfter);
    expect(stationaryDeclared).toMatchObject({
      movementType: MovementType.Stationary,
      mpUsed: 0,
      conversionStepCount: 1,
      conversionMpCost: 2,
      altitudeControlStepCount: 1,
      altitudeControlMpCost: 1,
    });

    // Ordinary unit without pending reserves omits all reserve fields.
    const ordinarySession = makeSession();
    const ordinaryUnit = ordinarySession.currentState.units['unit-player'];
    const ordinaryN1 = offsetHex(ordinaryUnit.position, Facing.North);
    const ordinaryAfter = executeAuthoritativeAIMovement({
      session: ordinarySession,
      grid,
      unitId: ordinaryUnit.id,
      unit: ordinaryUnit,
      capability: walk4,
      botPlayer: scriptedBot(
        scriptedMoveEvent(
          ordinaryUnit,
          ordinaryN1,
          Facing.North,
          MovementType.Walk,
        ),
      ),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      d6Roller: () => 6,
    });
    const [ordinaryDeclared] = movementDeclaredForCurrentTurn(ordinaryAfter);
    expect(ordinaryDeclared).toMatchObject({ to: ordinaryN1, mpUsed: 1 });
    expect('conversionStepCount' in ordinaryDeclared).toBe(false);
    expect('conversionMpCost' in ordinaryDeclared).toBe(false);
    expect('altitudeControlStepCount' in ordinaryDeclared).toBe(false);
    expect('altitudeControlMpCost' in ordinaryDeclared).toBe(false);
  });
});
