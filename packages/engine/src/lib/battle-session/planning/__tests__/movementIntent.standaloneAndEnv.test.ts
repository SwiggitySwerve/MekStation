/**
 * Focused regression tests for F2 budget-selector adapter integration in
 * `packages/engine/src/lib/battle-session/planning/movementIntent.ts`:
 * - Uses `getEnvironmentalMaxMP` for environmental Jump MP scaling (high/low
 *   gravity and zeroed effective Jump MP).
 * - Uses `hasPendingStandaloneStandUp` and `resolveStandingPostureAccounting`
 *   to retain paid standing MP (2 MP, or 1 MP when `runMP === 1`) in budget
 *   affordability and exclude Jump after standing up (both live standalone
 *   `UnitStood` and composed `STAND_UP`/`CAREFUL_STAND` posture items).
 * - Never treats already-consumed stands (`MovementDeclared`, `MovementLocked`,
 *   `UnitFell`, prior turn, locked unit, or re-proned unit) as available even
 *   when a caller passes a stale `hasJustStood: true` flag alongside live state.
 * - Never double-charges standing MP when `STAND_UP` is already in the ledger.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701`
 * - `megamek/src/megamek/common/moves/StartJumpStep.java:61`
 */

import { describe, expect, it } from '@jest/globals';

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectRouteCheckedAffordableBudgets,
  selectBudgetOptions,
} from '@/lib/battle-session/planning/movementIntent';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameSession,
  type ILocomotionLeg,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';

const ORIGIN = { q: 0, r: 0 };

function leg(hexCount: number, mpCost = hexCount): ILocomotionLeg {
  const path = Array.from({ length: hexCount }, (_, index) => ({
    q: 0,
    r: -(index + 1),
  }));
  return {
    from: { hex: ORIGIN, facingChange: 0 },
    to: { hex: path[path.length - 1] ?? ORIGIN, facingChange: 0 },
    path,
    mpCost,
  };
}

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-a',
    side: GameSide.Player,
    position: ORIGIN,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    prone: false,
    hullDown: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function buildSession(params: {
  readonly unit?: IUnitGameState;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  const unit = params.unit ?? makeUnit();
  const turn = params.turn ?? 1;
  return {
    id: 'budget-f2-session',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    config: {
      mapRadius: 6,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
      ...(params.environmentalConditions
        ? { environmentalConditions: params.environmentalConditions }
        : {}),
    },
    units: [
      {
        id: unit.id,
        name: 'Marauder',
        side: GameSide.Player,
        unitRef: 'mad-3r',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
    ],
    events: params.events ?? [],
    currentState: {
      turn,
      phase: GamePhase.Movement,
      status: GameStatus.Active,
      gameId: 'budget-f2-session',
      initiativeWinner: GameSide.Player,
      firstMover: GameSide.Player,
      activationIndex: 0,
      units: { [unit.id]: unit },
      turnEvents: params.events ?? [],
    },
  };
}

function stoodEvent(turn = 1, seq = 1): IGameEvent {
  return createUnitStoodEvent(
    'budget-f2-session',
    seq,
    turn,
    GamePhase.Movement,
    'unit-a',
    8,
    5,
  );
}

describe('F2 movementIntent budget selectors — environmental maxMP & standalone stand-up parity', () => {
  const jumperCap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 5,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };

  it('scales Jump budgetMp via getEnvironmentalMaxMP under high gravity, low gravity, and session fallback', () => {
    const fourHexMove = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(4, 4),
      Facing.North,
    );
    const threeHexMove = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(3, 3),
      Facing.North,
    );

    // High gravity 1.5g scales jumpMP 5 -> 3: 3-hex Jump fits, 4-hex Jump is unaffordable.
    const highGrav = createEnvironmentalConditions({ gravity: 1.5 });
    const highGrav3 = selectBudgetOptions(threeHexMove, {
      capability: jumperCap,
      currentHeat: 0,
      environmentalConditions: highGrav,
    });
    expect(highGrav3.find((b) => b.mode === MovementType.Jump)).toMatchObject({
      budgetMp: 3,
      ledgerMp: 3,
      affordable: true,
    });

    const highGrav4 = selectBudgetOptions(fourHexMove, {
      capability: jumperCap,
      currentHeat: 0,
      environmentalConditions: highGrav,
    });
    expect(highGrav4.find((b) => b.mode === MovementType.Jump)).toMatchObject({
      budgetMp: 3,
      ledgerMp: 4,
      affordable: false,
    });
    expect(
      selectRouteCheckedAffordableBudgets(
        fourHexMove,
        {
          capability: jumperCap,
          currentHeat: 0,
          environmentalConditions: highGrav,
        },
        null,
      ).map((b) => b.mode),
    ).toEqual([MovementType.Run]);

    // The same gravity via session.config.environmentalConditions fallback.
    const heavySession = buildSession({
      environmentalConditions: createEnvironmentalConditions({
        gravity: 1.5,
      }),
    });
    const heavyBudgets = selectBudgetOptions(fourHexMove, {
      capability: jumperCap,
      currentHeat: 0,
      session: heavySession,
      unitId: 'unit-a',
    });
    expect(
      heavyBudgets.find((b) => b.mode === MovementType.Jump),
    ).toMatchObject({
      budgetMp: 3,
      ledgerMp: 4,
      affordable: false,
    });

    // Gravity reducing jumpMP 2 -> 0 omits Jump entirely.
    const weakJumper: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 2,
    };
    const zeroedJump = selectBudgetOptions(INITIAL_MOVEMENT_INTENT_STATE, {
      capability: weakJumper,
      currentHeat: 0,
      environmentalConditions: createEnvironmentalConditions({
        gravity: 4,
      }),
    });
    expect(
      zeroedJump.find((b) => b.mode === MovementType.Jump),
    ).toBeUndefined();

    // Low gravity 0.5g scales jumpMP 4 -> 8: 6-hex move fits Jump.
    const lowGravCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 4,
    };
    const sixHexMove = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(6, 6),
      Facing.North,
    );
    const lowGrav = selectBudgetOptions(sixHexMove, {
      capability: lowGravCap,
      currentHeat: 0,
      environmentalConditions: createEnvironmentalConditions({ gravity: 0.5 }),
    });
    expect(lowGrav.find((b) => b.mode === MovementType.Jump)).toMatchObject({
      budgetMp: 8,
      ledgerMp: 6,
      affordable: true,
    });
  });

  it('retains paid standing MP and blocks Jump when session has a pending standalone UnitStood', () => {
    const session = buildSession({
      turn: 1,
      events: [stoodEvent(1)],
    });
    const threeHexNorth = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(3, 3),
      Facing.North,
    );

    const budgets = selectBudgetOptions(threeHexNorth, {
      capability: jumperCap,
      currentHeat: 0,
      session,
      unitId: 'unit-a',
    });

    // 2 (paid stand) + 3 (leg) = 5 MP -> Walk (4) unaffordable, Run (6) affordable, Jump omitted!
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 4,
      ledgerMp: 5,
      affordable: false,
    });
    expect(budgets.find((b) => b.mode === MovementType.Run)).toMatchObject({
      budgetMp: 6,
      ledgerMp: 5,
      affordable: true,
    });
    expect(budgets.find((b) => b.mode === MovementType.Jump)).toBeUndefined();

    expect(
      selectRouteCheckedAffordableBudgets(
        threeHexNorth,
        {
          capability: jumperCap,
          currentHeat: 0,
          session,
          unitId: 'unit-a',
        },
        null,
      ).map((b) => b.mode),
    ).toEqual([MovementType.Run]);

    // 5-hex leg (2 + 5 = 7 > Run 6) -> no budget affords the overspent composition.
    const fiveHexNorth = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(5, 5),
      Facing.North,
    );
    expect(
      selectRouteCheckedAffordableBudgets(
        fiveHexNorth,
        {
          capability: jumperCap,
          currentHeat: 0,
          session,
          unitId: 'unit-a',
        },
        null,
      ),
    ).toEqual([]);

    // runMP === 1 reduced stand cost (1 MP per GetUpStep.java:62).
    const run1Cap: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };
    const run1Budgets = selectBudgetOptions(INITIAL_MOVEMENT_INTENT_STATE, {
      capability: run1Cap,
      currentHeat: 0,
      session,
      unitId: 'unit-a',
    });
    expect(run1Budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject(
      {
        budgetMp: 1,
        ledgerMp: 1,
        affordable: true,
      },
    );
  });

  it('excludes Jump when STAND_UP / CAREFUL_STAND is in the ledger and never double-charges stand MP', () => {
    const withStandAndLeg = appendWaypointReducer(
      addPostureActionReducer(INITIAL_MOVEMENT_INTENT_STATE, 'STAND_UP', 2),
      leg(2, 2),
      Facing.North,
    );

    // Even if hasJustStood is also true, STAND_UP is already in the ledger: total is 4 MP (not 6), Jump omitted.
    const budgets = selectBudgetOptions(withStandAndLeg, {
      capability: jumperCap,
      currentHeat: 0,
      hasJustStood: true,
    });
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 4,
      ledgerMp: 4,
      affordable: true,
    });
    expect(budgets.find((b) => b.mode === MovementType.Jump)).toBeUndefined();
  });

  it('does not treat already-consumed stands (MovementDeclared, MovementLocked, UnitFell, prior turn, or stale flag) as available', () => {
    const threeHexNorth = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg(3, 3),
      Facing.North,
    );

    // 1. Prior-turn UnitStood + stale hasJustStood: true must be ignored because session is authoritative.
    const turn2Session = buildSession({
      turn: 2,
      events: [stoodEvent(1)],
    });
    const turn2Budgets = selectBudgetOptions(threeHexNorth, {
      capability: jumperCap,
      currentHeat: 0,
      session: turn2Session,
      unitId: 'unit-a',
      hasJustStood: true,
    });
    expect(
      turn2Budgets.find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({
      budgetMp: 4,
      ledgerMp: 3,
      affordable: true,
    });
    expect(
      turn2Budgets.find((b) => b.mode === MovementType.Jump),
    ).toMatchObject({
      budgetMp: 5,
      ledgerMp: 3,
      affordable: true,
    });

    // 2. Same-turn UnitStood consumed by MovementDeclared.
    const declaredSession = buildSession({
      turn: 1,
      events: [
        stoodEvent(1, 1),
        createMovementDeclaredEvent(
          'budget-f2-session',
          2,
          1,
          'unit-a',
          ORIGIN,
          ORIGIN,
          Facing.North,
          MovementType.Stationary,
          0,
          0,
          [ORIGIN],
        ),
      ],
    });
    const declaredBudgets = selectBudgetOptions(threeHexNorth, {
      capability: jumperCap,
      currentHeat: 0,
      session: declaredSession,
      unitId: 'unit-a',
      hasJustStood: true,
    });
    expect(
      declaredBudgets.find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 3, affordable: true });
    expect(
      declaredBudgets.find((b) => b.mode === MovementType.Jump),
    ).toMatchObject({ affordable: true });

    // 3. Same-turn UnitStood consumed by MovementLocked + Locked unit.
    const lockedSession = buildSession({
      turn: 1,
      unit: makeUnit({ lockState: LockState.Locked }),
      events: [
        stoodEvent(1, 1),
        createMovementLockedEvent('budget-f2-session', 2, 1, 'unit-a'),
      ],
    });
    const lockedBudgets = selectBudgetOptions(threeHexNorth, {
      capability: jumperCap,
      currentHeat: 0,
      session: lockedSession,
      unitId: 'unit-a',
      hasJustStood: true,
    });
    expect(
      lockedBudgets.find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 3, affordable: true });

    // 4. Same-turn UnitStood followed by UnitFell (re-prone): does NOT charge retained stand MP
    // before STAND_UP is composed, and still omits Jump while prone!
    const fellSession = buildSession({
      turn: 1,
      unit: makeUnit({ prone: true }),
      events: [
        stoodEvent(1, 1),
        createUnitFellEvent(
          'budget-f2-session',
          2,
          1,
          GamePhase.Movement,
          'unit-a',
          0,
          Facing.North,
          0,
          undefined,
          'Fell again',
        ),
      ],
    });
    const fellBudgets = selectBudgetOptions(INITIAL_MOVEMENT_INTENT_STATE, {
      capability: jumperCap,
      currentHeat: 0,
      session: fellSession,
      unitId: 'unit-a',
      hasJustStood: true,
    });
    expect(fellBudgets.find((b) => b.mode === MovementType.Walk)).toMatchObject(
      { ledgerMp: 0, affordable: true },
    );
    expect(
      fellBudgets.find((b) => b.mode === MovementType.Jump),
    ).toBeUndefined();
  });
});

it('counts the MP spent before a fall, and offers no jump to move on with', () => {
  const capability = { walkMP: 6, runMP: 9, jumpMP: 6 };
  const route = appendWaypointReducer(
    INITIAL_MOVEMENT_INTENT_STATE,
    leg(1),
    Facing.North,
  );
  const budgets = (unit: IUnitGameState) =>
    selectBudgetOptions(route, { unit, capability, currentHeat: 0 }).map(
      ({ mode, ledgerMp }) => [mode, ledgerMp],
    );

  // 2 to stand and 1 for the hex.
  expect(budgets(makeUnit({ prone: true }))).toEqual([
    [MovementType.Walk, 3],
    [MovementType.Run, 3],
  ]);
  const fallen = { mpSpent: 3, hexesMoved: 2 };
  expect(budgets(makeUnit({ prone: true, movingOnAfterFall: fallen }))).toEqual(
    [
      [MovementType.Walk, 6],
      [MovementType.Run, 6],
    ],
  );
  // No jump, whatever its posture.
  expect(budgets(makeUnit({ movingOnAfterFall: fallen }))).toEqual([
    [MovementType.Walk, 4],
    [MovementType.Run, 4],
  ]);
});
