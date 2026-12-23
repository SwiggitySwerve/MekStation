/**
 * Focused test suite for single-step forward lateral shift legality and
 * surcharge reconciliation (`lateral-legality-neon.md`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (`postCompilation`)
 * - `megamek/src/megamek/common/units/Mek.java:1384-1392` (`countBadLegs`)
 * - `megamek/src/megamek/common/units/Infantry.java:751-755` (`isUsingManAce`)
 */

import { describe, expect, it } from '@jest/globals';

import {
  declaredAIMovementPath,
  planAuthoritativeAIMovement,
} from '@/engine/aiMovementPlanning';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions';
import {
  commitValidatedMovement,
  planRunnerMovementLeg,
} from '@/simulation/runner/phases/movementCommit';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
  type MovementMotiveMode,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { createBattleArmorCombatState } from '@/utils/gameplay/battlearmor/state';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { buildInteractiveMovementTerrainEvents } from '@/utils/gameplay/gameSessionMovementTerrain';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  decomposeMovementSteps,
  lateralShiftMpSurcharge,
} from '@/utils/gameplay/movement/eventPathDecomposition';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';
import { lateralShiftUnitContextForUnit } from '@/utils/gameplay/movement/lateralShift';
import {
  getValidDestinations,
  planMovement,
} from '@/utils/gameplay/movement/validation';
import { createProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import { makeUnitAtOrigin } from './reachable.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.North].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.North].r,
};
const LATERAL_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northeast].r,
};
const LATERAL_LEFT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Northwest].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Northwest].r,
};
const REAR_RIGHT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Southeast].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Southeast].r,
};
const REAR_LEFT: IHexCoordinate = {
  q: ORIGIN.q + AXIAL_DIRECTION_DELTAS[Facing.Southwest].q,
  r: ORIGIN.r + AXIAL_DIRECTION_DELTAS[Facing.Southwest].r,
};

function makeGrid(
  terrain: Readonly<Record<string, string>> = {},
  elevations: Readonly<Record<string, number>> = {},
): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, terrain: tag });
  }
  for (const [key, elevation] of Object.entries(elevations)) {
    const hex = hexes.get(key);
    if (hex) hexes.set(key, { ...hex, elevation });
  }
  return { ...base, hexes };
}

function makeUnit(
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function lateralRightOf(from: IHexCoordinate, facing: Facing): IHexCoordinate {
  const dir = ((facing + 1) % 6) as Facing;
  return {
    q: from.q + AXIAL_DIRECTION_DELTAS[dir].q,
    r: from.r + AXIAL_DIRECTION_DELTAS[dir].r,
  };
}

function sessionAtMovement(m1Overrides: Partial<IGameUnit> = {}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      makeUnit('m1', GameSide.Player, m1Overrides),
      makeUnit('e1', GameSide.Opponent),
    ],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return session;
}

function unitAtOriginInSession(
  session: IGameSession,
  stateOverrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    ...session.currentState.units.m1,
    position: ORIGIN,
    facing: Facing.North,
    ...stateOverrides,
  };
}

function runnerStateWith(unit: IUnitGameState): IGameState {
  const base = createMinimalUnitState('e1', GameSide.Opponent, { q: 3, r: 0 });
  return {
    gameId: 'g1',
    turn: 1,
    phase: GamePhase.Movement,
    status: GameStatus.Active,
    units: {
      [unit.id]: unit,
      e1: base,
    },
    initiativeWinner: GameSide.Player,
    firstMover: GameSide.Player,
    activationIndex: 0,
    turnEvents: [],
  };
}

function psrCodes(
  events: readonly IGameEvent[],
): readonly (PSRTrigger | undefined)[] {
  return events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => (event.payload as IPSRTriggeredPayload).reasonCode);
}

describe('G1: Non-Mek Maneuvering Ace lateral exclusion (MovePath.java:271-292, Infantry.java:751-755)', () => {
  const NON_MEK_MODES: readonly MovementMotiveMode[] = [
    'tracked',
    'wheeled',
    'hover',
    'vtol',
    'wige',
    'naval',
    'hydrofoil',
    'submarine',
    'umu',
    'rail',
    'maglev',
  ];

  it('rejects MA lateral shifts for every non-Mek motive mode across plan, commit (supplied/unsupplied), preview, and decomposition', () => {
    const clearGrid = makeGrid();
    const waterGrid = makeGrid({
      [coordToKey(ORIGIN)]: JSON.stringify([
        { type: TerrainType.Water, level: 1 },
      ]),
      [coordToKey(LATERAL_RIGHT)]: JSON.stringify([
        { type: TerrainType.Water, level: 1 },
      ]),
    });
    const railGrid = makeGrid({
      [coordToKey(ORIGIN)]: JSON.stringify([{ type: 'rail', level: 0 }]),
      [coordToKey(LATERAL_RIGHT)]: JSON.stringify([{ type: 'rail', level: 0 }]),
    });

    for (const mode of NON_MEK_MODES) {
      const grid =
        mode === 'naval' || mode === 'hydrofoil' || mode === 'submarine'
          ? waterGrid
          : mode === 'rail' || mode === 'maglev'
            ? railGrid
            : clearGrid;
      const cap: IMovementCapability = {
        walkMP: 2,
        runMP: 3,
        jumpMP: 0,
        movementMode: mode,
      };
      const maUnit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        abilities: ['maneuvering_ace'],
      };

      expect(
        lateralShiftMpSurcharge({
          from: ORIGIN,
          to: LATERAL_RIGHT,
          fromFacing: Facing.North,
          toFacing: Facing.North,
          movementType: MovementType.Walk,
          path: [ORIGIN, LATERAL_RIGHT],
          movementCapability: cap,
          movementContext: {
            declaredMovementType: MovementType.Walk,
            pilotAbilities: ['maneuvering_ace'],
          },
        }),
      ).toBeNull();

      const planned = planMovement({
        grid,
        position: {
          unitId: maUnit.id,
          coord: ORIGIN,
          facing: Facing.North,
          prone: false,
        },
        destination: LATERAL_RIGHT,
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap,
        movementContext: {
          declaredMovementType: MovementType.Walk,
          pilotAbilities: ['maneuvering_ace'],
        },
      });
      expect(planned.valid).toBe(false);

      const supplied = validateCommittedMovement({
        grid,
        unit: maUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      const unsupplied = validateCommittedMovement({
        grid,
        unit: maUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap,
      });
      expect(supplied.valid).toBe(false);
      expect(unsupplied.valid).toBe(false);

      const validDests = getValidDestinations({
        grid,
        position: {
          unitId: maUnit.id,
          coord: ORIGIN,
          facing: Facing.North,
          prone: false,
        },
        movementType: MovementType.Walk,
        capability: cap,
        movementContext: {
          declaredMovementType: MovementType.Walk,
          pilotAbilities: ['maneuvering_ace'],
        },
      });
      expect(
        validDests.some(
          (hex) => hex.q === LATERAL_RIGHT.q && hex.r === LATERAL_RIGHT.r,
        ),
      ).toBe(false);

      const decomp = decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        path: [ORIGIN, LATERAL_RIGHT],
        grid,
        movementCapability: cap,
        movementContext: {
          declaredMovementType: MovementType.Walk,
          pilotAbilities: ['maneuvering_ace'],
        },
      });
      expect(decomp.steps.map((s) => s.kind)).toEqual([
        'turn',
        'forward',
        'turn',
      ]);
    }
  });

  it('rejects tracked vehicle + pavement road bonus + MA and VTOL/Hover MA or advanced-maneuver options (deferred)', () => {
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const trackedRoadCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const maUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      abilities: ['maneuvering_ace'],
    };

    for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
      expect(
        validateCommittedMovement({
          grid: pavementGrid,
          unit: maUnit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Run,
          capability: trackedRoadCap,
          ...(path ? { path } : {}),
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    }

    // Hover and VTOL remain deferred even with MA or optionalRules strings.
    for (const mode of ['hover', 'vtol'] as const) {
      const cap: IMovementCapability = {
        walkMP: 2,
        runMP: 3,
        jumpMP: 0,
        movementMode: mode,
        movementHeatProfile: 'none',
      };
      expect(
        validateCommittedMovement({
          grid: makeGrid(),
          unit: maUnit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap,
          optionalRules: [
            'advanced_ground_movement_vehicle_advanced_maneuvers',
          ],
          path: [ORIGIN, LATERAL_RIGHT],
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    }
  });

  it('rejects field-artillery infantry (turnsAreFree: false), ProtoMech, non-Mek unitType, and non-Mek combatState even with MA', () => {
    const clearGrid = makeGrid();

    // Field-artillery conventional infantry: turnsAreFree=false, movementTerrainProfile='infantry'
    const fieldArtilleryCap: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      turnsAreFree: false,
    };
    const maUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      abilities: ['maneuvering_ace'],
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: fieldArtilleryCap,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });

    // ProtoMech with walk mode (both with and without movementHeatProfile:'none')
    const walkOnlyCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'walk',
    };
    const protoUnit: IUnitGameState = {
      ...maUnit,
      unitType: 'ProtoMech',
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: protoUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: walkOnlyCap,
        path: [ORIGIN, LATERAL_RIGHT],
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: protoUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: walkOnlyCap,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });

    // Non-Mek unit types on minimal walk capability
    for (const unitType of [
      'Vehicle',
      'Tank',
      'Infantry',
      'BattleArmor',
      'VTOL',
      'Aerospace',
    ]) {
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: { ...maUnit, unitType },
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: walkOnlyCap,
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    }

    // Non-Mek combatState envelopes without unitType
    const nonMekCombatStates: readonly NonNullable<
      IUnitGameState['combatState']
    >[] = [
      {
        kind: 'vehicle',
        state: createVehicleCombatState({
          unitId: 'v1',
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        }),
      },
      {
        kind: 'proto',
        state: createProtoMechCombatState({
          unitId: 'p1',
          chassisType: ProtoChassis.BIPED,
          hasMainGun: false,
          armorByLocation: {},
          structureByLocation: {},
        }),
      },
      {
        kind: 'squad',
        state: createBattleArmorCombatState({
          unitId: 'ba1',
          squadSize: 4,
          armorPointsPerTrooper: 6,
        }),
      },
      {
        kind: 'aero',
        state: createAerospaceCombatState({
          maxSI: 4,
          armorByArc: { nose: 10, leftWing: 10, rightWing: 10, aft: 10 },
          heatSinks: 10,
          fuelPoints: 80,
          safeThrust: 4,
          maxThrust: 6,
        }),
      },
    ];
    for (const combatState of nonMekCombatStates) {
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: { ...maUnit, combatState },
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: walkOnlyCap,
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    }

    // LAM in AirMek or Fighter mode is rejected; LAM in Mek mode + MA is allowed (extends BipedMek).
    const lamCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 4,
      movementMode: 'walk',
      unitHeightProfile: { kind: 'lam', standingHeight: 1 },
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...maUnit, conversionMode: 'mek' },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: lamCap,
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...maUnit, conversionMode: 'fighter' },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: lamCap,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
  });
});

describe('G2: QuadMek ordinary (+1) vs QuadMek + MA (+0) parity (MovePath.java:272-277, SideStepStep.java:51-57)', () => {
  it('allows ordinary non-MA QuadMek lateral shift at +1 surcharge across commit, plan, preview, decomposition, runner, interactive, and AI', () => {
    const clearGrid = makeGrid();
    const woodsGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods,
    });
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });

    const nonMaQuad: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isQuad: true,
    };
    const cap2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const cap1: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };

    // Clear: entry 1 + surcharge 1 = 2 MP (accepts at walkMP=2, rejects at walkMP=1)
    for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: nonMaQuad,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap2,
          ...(path ? { path } : {}),
        }),
      ).toMatchObject({
        valid: true,
        mpCost: 2,
        heatGenerated: 1,
        path: [ORIGIN, LATERAL_RIGHT],
      });
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: nonMaQuad,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap1,
          ...(path ? { path } : {}),
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 2 });
    }

    // Light Woods: entry 2 + surcharge 1 = 3 MP (rejects at walkMP=2, accepts at walkMP=3)
    expect(
      validateCommittedMovement({
        grid: woodsGrid,
        unit: nonMaQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap2,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
    expect(
      validateCommittedMovement({
        grid: woodsGrid,
        unit: nonMaQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 3, path: [ORIGIN, LATERAL_RIGHT] });

    // CompendiumAdapter-style standUpLegProfile: 'quad' without mekLegProfile / isQuad also works at +1
    const standUpQuadCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      standUpCapability: { standUpLegProfile: 'quad' },
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: makeUnitAtOrigin(),
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: standUpQuadCap,
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });

    // Damaged leg on QuadMek does NOT block lateral shift (MovePath.java:272-277 has no bad-leg gate).
    // It costs 1 of the 3 walking MP.
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...nonMaQuad, destroyedLocations: ['left_leg'] },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });

    // Post-stand non-MA Quad ties normal turning (1 < 1 false -> normal [turn(0), forward, turn(1)])
    const postStandDecomp = decomposeMovementSteps({
      from: ORIGIN,
      to: LATERAL_RIGHT,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      path: [ORIGIN, LATERAL_RIGHT],
      grid: clearGrid,
      startsAfterStanding: true,
      movementCapability: { ...cap2, mekLegProfile: 'quad' },
      movementContext: { declaredMovementType: MovementType.Walk },
    });
    expect(postStandDecomp.steps.map((s) => s.kind)).toEqual([
      'turn',
      'forward',
      'turn',
    ]);

    // Runner plan + commit on Pavement Run: mpCost=2, lateral step, 0 Skidding PSRs!
    const runnerUnit: IUnitGameState = {
      ...createMinimalUnitState('m1', GameSide.Player, ORIGIN),
      facing: Facing.North,
      isQuad: true,
    };
    const runnerEvents: IGameEvent[] = [];
    const plannedLeg = planRunnerMovementLeg({
      grid: pavementGrid,
      unitId: 'm1',
      unit: runnerUnit,
      payload: {
        unitId: 'm1',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Run,
        mpUsed: 0,
        heatGenerated: 0,
      },
      validationCapability: cap2,
      validationHeat: 0,
    });
    expect(plannedLeg.validation).toMatchObject({ valid: true, mpCost: 2 });
    commitValidatedMovement({
      currentState: runnerStateWith(runnerUnit),
      events: runnerEvents,
      gameId: 'g1',
      grid: pavementGrid,
      unitId: 'm1',
      unit: runnerUnit,
      payload: {
        unitId: 'm1',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Run,
        mpUsed: 0,
        heatGenerated: 0,
      },
      validationCapability: plannedLeg.capability,
      mpCost: plannedLeg.validation.mpCost,
      heatGenerated: plannedLeg.validation.heatGenerated,
      path: plannedLeg.validation.path,
      pathPlanned: true,
      turnRules: plannedLeg.turnRules,
      startsAfterStanding: plannedLeg.startsAfterStanding,
      hullDownExitAttempt: plannedLeg.hullDownExitAttempt,
      movementContext: plannedLeg.movementContext,
      d6Roller: () => 4,
    });
    const declared = runnerEvents.find(
      (e) => e.type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared.mpUsed).toBe(2);
    expect(declared.steps?.map((s) => s.kind)).toEqual(['lateral']);
    expect(psrCodes(runnerEvents)).toEqual([]);

    // Interactive end-to-end Run on Pavement: mpUsed=2, 0 Skidding PSRs!
    const session = sessionAtMovement({ isQuad: true });
    const sessionM1 = session.currentState.units.m1;
    const sessionTarget = lateralRightOf(sessionM1.position, sessionM1.facing);
    const sessionPavementGrid = makeGrid({
      [coordToKey(sessionM1.position)]: TerrainType.Pavement,
      [coordToKey(sessionTarget)]: TerrainType.Pavement,
    });
    const before = session.events.length;
    const moved = applyInteractiveSessionMovement({
      session,
      grid: sessionPavementGrid,
      movementByUnit: new Map([['m1', cap2]]),
      unitId: 'm1',
      to: sessionTarget,
      facing: sessionM1.facing,
      movementType: MovementType.Run,
    });
    const delta = moved.events.slice(before);
    expect(
      (
        delta.find((e) => e.type === GameEventType.MovementDeclared)
          ?.payload as IMovementDeclaredPayload
      ).mpUsed,
    ).toBe(2);
    expect(psrCodes(delta)).toEqual([]);

    // AI planning (`planAuthoritativeAIMovement`) also honors isQuad without pre-injected mekLegProfile
    const aiUnit = unitAtOriginInSession(session, { isQuad: true });
    const aiPlan = planAuthoritativeAIMovement({
      session,
      grid: clearGrid,
      unitId: 'm1',
      unit: aiUnit,
      capability: cap2,
      moveEvent: {
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 0,
          heatGenerated: 0,
        },
      },
    });
    expect(aiPlan).toMatchObject({ valid: true, mpCost: 2 });
    expect(
      declaredAIMovementPath(
        {
          session,
          grid: clearGrid,
          unitId: 'm1',
          unit: aiUnit,
          capability: cap2,
          moveEvent: {
            type: GameEventType.MovementDeclared,
            payload: {
              unitId: 'm1',
              from: ORIGIN,
              to: LATERAL_RIGHT,
              facing: Facing.North,
              movementType: MovementType.Walk,
              mpUsed: 0,
              heatGenerated: 0,
            },
          },
        },
        aiPlan,
      ),
    ).toEqual([ORIGIN, LATERAL_RIGHT]);
  });

  it('keeps QuadMek + MA at +0 surcharge (1 MP Clear, 2 MP Light Woods, beats post-stand)', () => {
    const clearGrid = makeGrid();
    const woodsGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods,
    });
    const maQuad: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isQuad: true,
      abilities: ['maneuvering_ace'],
    };

    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 1, runMP: 2, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 1, path: [ORIGIN, LATERAL_RIGHT] });
    expect(
      validateCommittedMovement({
        grid: woodsGrid,
        unit: maQuad,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });
  });
});

describe('G3: QuadVee vehicle mode and converting exclusions (MovePath.java:275-277)', () => {
  const quadVeeCap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    movementMode: 'walk',
    unitHeight: 1,
    unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
  };

  it('allows QuadVee in Mek mode (non-converting) at +1 (ordinary) and +0 (MA)', () => {
    const clearGrid = makeGrid();
    const mekModeUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      unitType: 'QuadVee',
      isQuad: true,
      conversionMode: 'mek',
    };
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: mekModeUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { ...quadVeeCap, walkMP: 2, runMP: 3 },
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });

    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...mekModeUnit, abilities: ['maneuvering_ace'] },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { ...quadVeeCap, walkMP: 1, runMP: 2 },
      }),
    ).toMatchObject({ valid: true, mpCost: 1, path: [ORIGIN, LATERAL_RIGHT] });
  });

  it('blocks QuadVee in vehicle mode even with isQuad and MA across commit, runner, interactive terrain, and AI', () => {
    const clearGrid = makeGrid();
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const vehicleModes = ['vehicle', 'tracked', 'wheeled', 1] as const;

    for (const conversionMode of vehicleModes) {
      const unit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        isQuad: true,
        conversionMode,
        abilities: ['maneuvering_ace'],
      };
      const tightCap: IMovementCapability = {
        ...quadVeeCap,
        walkMP: 2,
        runMP: 3,
      };
      for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
        expect(
          validateCommittedMovement({
            grid: clearGrid,
            unit,
            to: LATERAL_RIGHT,
            facing: Facing.North,
            movementType: MovementType.Walk,
            capability: tightCap,
            ...(path ? { path } : {}),
          }),
        ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });
      }
    }

    // QuadVee in vehicle mode WITHOUT unitHeightProfile (walk capability unchanged by runtimeCapability):
    // must still be blocked by explicit lateralShiftUnit.isQuadVeeVehicleMode even with MA.
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: {
          ...makeUnitAtOrigin(),
          unitType: 'QuadVee',
          isQuad: true,
          conversionMode: 'vehicle',
          abilities: ['maneuvering_ace'],
        },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 3 });

    // Runner & AI also reject vehicle-mode QuadVee lateral at walkMP=2 even when mekLegProfile:'quad' was stamped
    const vehicleUnit: IUnitGameState = {
      ...createMinimalUnitState('m1', GameSide.Player, ORIGIN),
      facing: Facing.North,
      isQuad: true,
      conversionMode: 'tracked',
      abilities: ['maneuvering_ace'],
    };
    const stampedCap: IMovementCapability = {
      ...quadVeeCap,
      walkMP: 2,
      runMP: 3,
      mekLegProfile: 'quad',
    };
    const runnerPlan = planRunnerMovementLeg({
      grid: clearGrid,
      unitId: 'm1',
      unit: vehicleUnit,
      payload: {
        unitId: 'm1',
        from: ORIGIN,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 0,
        heatGenerated: 0,
      },
      validationCapability: stampedCap,
      validationHeat: 0,
    });
    expect(runnerPlan.validation).toMatchObject({ valid: false, mpCost: 3 });

    const session = sessionAtMovement({
      isQuad: true,
      abilities: ['maneuvering_ace'],
    });
    const trackedSessionUnit = unitAtOriginInSession(session, {
      isQuad: true,
      conversionMode: 'tracked',
      abilities: ['maneuvering_ace'],
    });
    const aiPlan = planAuthoritativeAIMovement({
      session,
      grid: clearGrid,
      unitId: 'm1',
      unit: trackedSessionUnit,
      capability: stampedCap,
      moveEvent: {
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 0,
          heatGenerated: 0,
        },
      },
    });
    expect(aiPlan).toMatchObject({ valid: false, mpCost: 3 });

    // Interactive terrain replay: vehicle-mode QuadVee on Pavement Run at mpUsed=3 is non-lateral
    const terrainEvents = buildInteractiveMovementTerrainEvents(
      session,
      {
        grid: pavementGrid,
        fromFacing: Facing.North,
        mover: trackedSessionUnit,
        capability: {
          ...quadVeeCap,
          walkMP: 4,
          runMP: 6,
          mekLegProfile: 'quad',
        },
        declared: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Run,
          mpUsed: 3,
          heatGenerated: 0,
          path: [ORIGIN, LATERAL_RIGHT],
        },
      },
      session.events.length,
    );
    // Vehicle-mode QuadVee is still a BattleMech-like unitType (undefined) on Pavement Run:
    // non-lateral turn-forward-turn triggers Skidding at movement-step:2 (not suppressed as lateral).
    expect(psrCodes(terrainEvents)).toContain(PSRTrigger.Skidding);
  });

  it('blocks converting QuadVee in Mek mode even with isQuad and MA across commit, runner, interactive terrain, and AI', () => {
    const clearGrid = makeGrid();
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const convertingUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isQuad: true,
      conversionMode: 'mek',
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 2,
      abilities: ['maneuvering_ace'],
    };

    // Reserved conversion (2) + normal turn-forward-turn (3) = 5 MP -> rejects at walkMP=4
    for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: convertingUnit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: quadVeeCap, // walkMP=4
          ...(path ? { path } : {}),
        }),
      ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 5 });
    }

    // At walkMP=5: commits at 5 MP (not 3 or 4 MP)
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: convertingUnit,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { ...quadVeeCap, walkMP: 5, runMP: 8 },
      }),
    ).toMatchObject({ valid: true, mpCost: 5, path: [ORIGIN, LATERAL_RIGHT] });

    // Interactive terrain replay after pending conversion cleared from mover uses declared.conversionStepCount/conversionMpCost
    const session = sessionAtMovement({
      isQuad: true,
      abilities: ['maneuvering_ace'],
    });
    const terrainEvents = buildInteractiveMovementTerrainEvents(
      session,
      {
        grid: pavementGrid,
        fromFacing: Facing.North,
        mover: unitAtOriginInSession(session, {
          isQuad: true,
          conversionMode: 'mek',
          abilities: ['maneuvering_ace'],
        }),
        capability: {
          ...quadVeeCap,
          walkMP: 5,
          runMP: 8,
          mekLegProfile: 'quad',
        },
        declared: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Run,
          mpUsed: 3, // 2 conversion + 1 entry (would falsely look like MA quad lateral if conversion gate missed!)
          heatGenerated: 2,
          conversionStepCount: 1,
          conversionMpCost: 2,
          path: [ORIGIN, LATERAL_RIGHT],
        },
      },
      session.events.length,
    );
    expect(psrCodes(terrainEvents)).toContain(PSRTrigger.Skidding);
  });
});

describe('G4: TripodMek intact (+1 even with MA) vs damaged TripodMek (blocked even with MA) (MovePath.java:290, SideStepStep.java:51-57)', () => {
  it('allows intact TripodMek lateral shift at +1 surcharge (without and with MA) and preserves post-stand tie policy', () => {
    const clearGrid = makeGrid();
    const pavementGrid = makeGrid({
      [coordToKey(ORIGIN)]: TerrainType.Pavement,
      [coordToKey(LATERAL_RIGHT)]: TerrainType.Pavement,
    });
    const intactTripod: IUnitGameState = {
      ...makeUnitAtOrigin(),
      isTripod: true,
      destroyedLocations: [],
    };
    const intactTripodMa: IUnitGameState = {
      ...intactTripod,
      abilities: ['maneuvering_ace'],
    };
    const cap2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const cap1: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };

    // Intact Tripod without MA: +1 surcharge -> 2 MP Clear
    for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit: intactTripod,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap2,
          ...(path ? { path } : {}),
        }),
      ).toMatchObject({
        valid: true,
        mpCost: 2,
        path: [ORIGIN, LATERAL_RIGHT],
      });
    }

    // Intact Tripod WITH MA: still +1 surcharge (NOT +0! SideStepStep.java:51 is QuadMek-only)
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: intactTripodMa,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap1,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 2 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: intactTripodMa,
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap2,
      }),
    ).toMatchObject({ valid: true, mpCost: 2, path: [ORIGIN, LATERAL_RIGHT] });

    // Post-stand intact Tripod (with or without MA): +1 ties normalTurningCost=1 -> NOT lateral (4 MP with 2 MP stand-up)
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: { ...intactTripodMa, hullDown: true },
        to: LATERAL_RIGHT,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 4 });

    // Interactive end-to-end Run on Pavement for intact Tripod without MA: mpUsed=2, 0 Skidding PSRs!
    const session = sessionAtMovement({ isTripod: true });
    const sessionM1 = session.currentState.units.m1;
    const sessionTarget = lateralRightOf(sessionM1.position, sessionM1.facing);
    const sessionPavementGrid = makeGrid({
      [coordToKey(sessionM1.position)]: TerrainType.Pavement,
      [coordToKey(sessionTarget)]: TerrainType.Pavement,
    });
    const before = session.events.length;
    const moved = applyInteractiveSessionMovement({
      session,
      grid: sessionPavementGrid,
      movementByUnit: new Map([['m1', cap2]]),
      unitId: 'm1',
      to: sessionTarget,
      facing: sessionM1.facing,
      movementType: MovementType.Run,
    });
    const delta = moved.events.slice(before);
    expect(
      (
        delta.find((e) => e.type === GameEventType.MovementDeclared)
          ?.payload as IMovementDeclaredPayload
      ).mpUsed,
    ).toBe(2);
    expect(psrCodes(delta)).toEqual([]);

    // AI planning (`planAuthoritativeAIMovement`) also prices intact Tripod at 2 MP
    const aiPlan = planAuthoritativeAIMovement({
      session,
      grid: clearGrid,
      unitId: 'm1',
      unit: unitAtOriginInSession(session, { isTripod: true }),
      capability: cap2,
      moveEvent: {
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 0,
          heatGenerated: 0,
        },
      },
    });
    expect(aiPlan).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('blocks damaged TripodMek (any destroyed leg) even with MA across commit, runner, interactive terrain, and AI', () => {
    const clearGrid = makeGrid();
    const cap2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    for (const badLeg of ['left_leg', 'right_leg', 'center_leg'] as const) {
      const damagedTripodMa: IUnitGameState = {
        ...makeUnitAtOrigin(),
        isTripod: true,
        destroyedLocations: [badLeg],
        abilities: ['maneuvering_ace'],
      };

      // The lost leg leaves 1 MP, so no commit can show the price: ask the
      // side-step owner.
      expect(
        lateralShiftMpSurcharge({
          from: ORIGIN,
          to: LATERAL_RIGHT,
          fromFacing: Facing.North,
          toFacing: Facing.North,
          movementType: MovementType.Walk,
          path: [ORIGIN, LATERAL_RIGHT],
          movementCapability: cap2,
          movementContext: {
            declaredMovementType: MovementType.Walk,
            pilotAbilities: damagedTripodMa.abilities,
            lateralShiftUnit: lateralShiftUnitContextForUnit(
              damagedTripodMa,
              cap2,
            ),
          },
        }),
      ).toBeNull();

      for (const path of [undefined, [ORIGIN, LATERAL_RIGHT]] as const) {
        expect(
          validateCommittedMovement({
            grid: clearGrid,
            unit: damagedTripodMa,
            to: LATERAL_RIGHT,
            facing: Facing.North,
            movementType: MovementType.Walk,
            capability: cap2,
            ...(path ? { path } : {}),
          }),
        ).toMatchObject({ valid: false, reason: 'InsufficientMP' });
      }

      // Runner rejects at walkMP=2
      const runnerUnit: IUnitGameState = {
        ...createMinimalUnitState('m1', GameSide.Player, ORIGIN),
        facing: Facing.North,
        isTripod: true,
        destroyedLocations: [badLeg],
        abilities: ['maneuvering_ace'],
      };
      const runnerPlan = planRunnerMovementLeg({
        grid: clearGrid,
        unitId: 'm1',
        unit: runnerUnit,
        payload: {
          unitId: 'm1',
          from: ORIGIN,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 0,
          heatGenerated: 0,
        },
        validationCapability: cap2,
        validationHeat: 0,
      });
      expect(runnerPlan.validation).toMatchObject({ valid: false });

      // AI rejects at walkMP=2
      const session = sessionAtMovement({
        isTripod: true,
        abilities: ['maneuvering_ace'],
      });
      const aiPlan = planAuthoritativeAIMovement({
        session,
        grid: clearGrid,
        unitId: 'm1',
        unit: unitAtOriginInSession(session, {
          isTripod: true,
          destroyedLocations: [badLeg],
          abilities: ['maneuvering_ace'],
        }),
        capability: cap2,
        moveEvent: {
          type: GameEventType.MovementDeclared,
          payload: {
            unitId: 'm1',
            from: ORIGIN,
            to: LATERAL_RIGHT,
            facing: Facing.North,
            movementType: MovementType.Walk,
            mpUsed: 0,
            heatGenerated: 0,
          },
        },
      });
      expect(aiPlan).toMatchObject({ valid: false });
    }

    // Tripod capability without intact-leg proof does NOT infer intact legs and does NOT fall through to Biped+MA
    const tripodStandUpOnlyCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      standUpCapability: { standUpLegProfile: 'tripod' },
    };
    expect(
      lateralShiftMpSurcharge({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        path: [ORIGIN, LATERAL_RIGHT],
        movementCapability: tripodStandUpOnlyCap,
        movementContext: {
          declaredMovementType: MovementType.Walk,
          pilotAbilities: ['maneuvering_ace'],
        },
      }),
    ).toBeNull();
  });
});

describe('G5: Out-of-scope backward gates, occupancy/terrain/explicit-path invariants, and historical fallback non-expansion', () => {
  it('keeps backward lateral neighbors out of scope for Quad, MA Quad, and intact Tripod', () => {
    const clearGrid = makeGrid();
    const cap: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    for (const rearHex of [REAR_RIGHT, REAR_LEFT]) {
      for (const [unit, expectedMp] of [
        [{ ...makeUnitAtOrigin(), isQuad: true }, 5],
        [
          {
            ...makeUnitAtOrigin(),
            isQuad: true,
            abilities: ['maneuvering_ace'],
          },
          5,
        ],
        // Intact Tripod pays only 1 MP per consecutive turn run (1 + 1 + 1 = 3 MP),
        // NOT backward lateral (which would cost 2 MP).
        [{ ...makeUnitAtOrigin(), isTripod: true, destroyedLocations: [] }, 3],
      ] as readonly (readonly [IUnitGameState, number])[]) {
        expect(
          validateCommittedMovement({
            grid: clearGrid,
            unit,
            to: rearHex,
            facing: Facing.North,
            movementType: MovementType.Walk,
            capability: cap,
            path: [ORIGIN, rearHex],
          }),
        ).toMatchObject({ valid: true, mpCost: expectedMp });
      }
    }
  });

  it('preserves occupancy, elevation, Jump/Stationary, and explicit 3-hex path gates for non-MA Quad and intact Tripod', () => {
    const baseGrid = makeGrid();
    const occupiedHexes = new Map(baseGrid.hexes);
    const targetHex = occupiedHexes.get(coordToKey(LATERAL_RIGHT));
    if (targetHex) {
      occupiedHexes.set(coordToKey(LATERAL_RIGHT), {
        ...targetHex,
        occupantId: 'enemy-1',
      });
    }
    const occupiedGrid: IHexGrid = { ...baseGrid, hexes: occupiedHexes };
    const cliffGrid = makeGrid({}, { [coordToKey(LATERAL_RIGHT)]: 3 });
    const clearGrid = makeGrid();

    for (const [unit, expectedThreeHexMp] of [
      [{ ...makeUnitAtOrigin(), isQuad: true }, 6],
      // Intact Tripod: 1 (N1) + 1 (2-hexside turn run) + 1 (LATERAL_RIGHT) + 1 (2-hexside turn run) = 4 MP
      [{ ...makeUnitAtOrigin(), isTripod: true, destroyedLocations: [] }, 4],
    ] as readonly (readonly [IUnitGameState, number])[]) {
      const cap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 4 };
      expect(
        validateCommittedMovement({
          grid: occupiedGrid,
          unit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap,
        }),
      ).toMatchObject({ valid: false, reason: 'DestinationOccupied' });
      expect(
        validateCommittedMovement({
          grid: cliffGrid,
          unit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap,
        }),
      ).toMatchObject({ valid: false, reason: 'TerrainBlocked' });
      expect(
        validateCommittedMovement({
          grid: clearGrid,
          unit,
          to: LATERAL_RIGHT,
          facing: Facing.North,
          movementType: MovementType.Walk,
          capability: cap,
          path: [ORIGIN, N1, LATERAL_RIGHT],
        }),
      ).toMatchObject({
        valid: false,
        reason: 'InsufficientMP',
        mpCost: expectedThreeHexMp,
      });
      expect(
        lateralShiftMpSurcharge({
          from: ORIGIN,
          to: LATERAL_LEFT,
          fromFacing: Facing.North,
          toFacing: Facing.North,
          movementType: MovementType.Jump,
          path: [ORIGIN, LATERAL_LEFT],
          movementCapability: cap,
          turnRules: groundTurnRulesForUnit(unit, cap),
          movementContext: { declaredMovementType: MovementType.Jump },
        }),
      ).toBeNull();
    }
  });

  it('does not expand historical movementContext === undefined fallback', () => {
    const clearGrid = makeGrid();
    const woodsGrid = makeGrid({
      [coordToKey(LATERAL_RIGHT)]: TerrainType.LightWoods,
    });

    // Historical quad fallback retains +0 surcharge on Light Woods (mpUsed=2)
    expect(
      decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        path: [ORIGIN, LATERAL_RIGHT],
        grid: woodsGrid,
        movementCapability: {
          walkMP: 2,
          runMP: 3,
          jumpMP: 0,
          mekLegProfile: 'quad',
        },
      }).steps.map((s) => s.kind),
    ).toEqual(['lateral']);

    // Historical fallback does NOT expand to infer +1 non-MA quad at mpUsed=3 on Light Woods
    expect(
      decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 3,
        path: [ORIGIN, LATERAL_RIGHT],
        grid: woodsGrid,
        movementCapability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          mekLegProfile: 'quad',
        },
      }).steps.map((s) => s.kind),
    ).toEqual(['turn', 'forward', 'turn']);

    // Historical biped fallback still classifies mpUsed=2 on Clear
    expect(
      decomposeMovementSteps({
        from: ORIGIN,
        to: LATERAL_RIGHT,
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        path: [ORIGIN, LATERAL_RIGHT],
        grid: clearGrid,
      }).steps.map((s) => s.kind),
    ).toEqual(['lateral']);
  });
});
