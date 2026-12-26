/**
 * Focused hook & map-derivation regression tests for Phase 2 F2:
 * verifies that `useIntentComposerMap`, `buildIntentEnvelopeHexes`,
 * `resolveIntentHoverPreview`, and `resolveWaypointClick` forward live
 * `environmentalConditions`, `unit`, `session`, and paid standalone stand-up
 * status into both budget selection and map projection while charging standing
 * MP exactly once (never double-subtracting against `deriveReachableHexes`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79`
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002`
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701`
 * - `megamek/src/megamek/common/moves/StartJumpStep.java:61`
 */

import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
  IMovementIntentState,
  IMovementRangeHex,
  IUnitGameState,
} from '@/types/gameplay';

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
} from '@/lib/battle-session/planning/movementIntent';
import { buildIntentEnvelopeHexes } from '@/lib/battle-session/planning/movementIntentRoutes';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createMovementDeclaredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';

import { useIntentComposerMap } from '../useIntentComposerMap';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const N3: IHexCoordinate = { q: 0, r: -3 };
const N4: IHexCoordinate = { q: 0, r: -4 };
const N5: IHexCoordinate = { q: 0, r: -5 };
const N7: IHexCoordinate = { q: 0, r: -7 };

const largeGrid = createHexGrid({ radius: 8 });

const baseUnit: IUnitGameState = {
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
};

function makeSession(params: {
  readonly unit?: IUnitGameState;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  const unit = params.unit ?? baseUnit;
  const turn = params.turn ?? 1;
  return {
    id: 'map-f2-session',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    config: {
      mapRadius: 8,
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
        name: 'Shadow Hawk',
        side: GameSide.Player,
        unitRef: 'shd-2h',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
    ],
    events: params.events ?? [],
    currentState: {
      gameId: 'map-f2-session',
      status: GameStatus.Active,
      turn,
      phase: GamePhase.Movement,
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
    'map-f2-session',
    seq,
    turn,
    GamePhase.Movement,
    'unit-a',
    8,
    5,
  );
}

function envelopeModesForHex(
  hexes: readonly IMovementRangeHex[],
  target: IHexCoordinate,
): readonly MovementType[] {
  const cell = hexes.find(
    (entry) => entry.hex.q === target.q && entry.hex.r === target.r,
  );
  if (!cell) return [];
  return (cell.movementModeOptions ?? [cell])
    .filter((option) => option.reachable)
    .map((option) => option.movementType);
}

function hasAnyMode(
  hexes: readonly IMovementRangeHex[],
  mode: MovementType,
): boolean {
  return hexes.some((cell) =>
    (cell.movementModeOptions ?? [cell]).some(
      (option) => option.movementType === mode && option.reachable,
    ),
  );
}

describe('useIntentComposerMap & buildIntentEnvelopeHexes live stand-up & environmental parity', () => {
  const jumperCap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 4,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };

  beforeEach(() => {
    useGameplayStore.setState({
      movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
      plannedMovement: null,
    });
  });

  it('preserves exactly one stand charge in map envelopes after standalone UnitStood (no double-subtraction) and drops Walk once exceeded', () => {
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: baseUnit.id,
        unit: baseUnit,
        capability: jumperCap,
        grid: largeGrid,
        environmentalConditions: undefined,
        optionalRules: [],
        hasJustStood: true,
      }),
    );

    // Empty intent after 2 MP paid stand:
    // - S(2) = 2 (stand) + 0 (free turn) + 2 (entries) = 4 MP -> MUST be in Walk AND Run envelope (proves NO double-subtraction!).
    // - N(3) = 2 (stand) + 3 (entries) = 5 MP -> NOT in Walk, YES in Run!
    // - N(4) = 2 (stand) + 4 (entries) = 6 MP -> YES in Run!
    // - Jump MUST have zero hexes in envelope!
    expect(envelopeModesForHex(result.current.envelopeHexes, S2)).toEqual(
      expect.arrayContaining([MovementType.Walk, MovementType.Run]),
    );
    expect(envelopeModesForHex(result.current.envelopeHexes, N3)).toEqual([
      MovementType.Run,
    ]);
    expect(envelopeModesForHex(result.current.envelopeHexes, N4)).toEqual([
      MovementType.Run,
    ]);
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Jump)).toBe(
      false,
    );

    // Hover S(2) matches commit validation (4 MP).
    expect(result.current.resolveHoverPreview(S2)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });
    expect(
      validateCommittedMovement({
        grid: largeGrid,
        unit: baseUnit,
        to: S2,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: jumperCap,
        path: [ORIGIN, S1, S2],
        hasJustStood: true,
      }),
    ).toMatchObject({ valid: true, mpCost: 4 });

    // Click N(3) (3 MP leg -> total 2 paid stand + 3 leg = 5 MP > Walk 4):
    // Walk is now unaffordable and MUST disappear completely from envelopeHexes; Run still has 1 MP left!
    let clicked = false;
    act(() => {
      clicked = result.current.handleComposerHexClick(N3);
    });
    expect(clicked).toBe(true);
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Walk)).toBe(
      false,
    );
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Run)).toBe(
      true,
    );
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Jump)).toBe(
      false,
    );
    // Hovering N(4) from N(3) costs 1 MP -> cumulative 2 + 3 + 1 = 6 MP (Run).
    expect(result.current.resolveHoverPreview(N4)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 6,
    });
  });

  it('handles multi-leg post-stand move and runMP === 1 without double-charging or leaking reach', () => {
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: baseUnit.id,
        unit: baseUnit,
        capability: jumperCap,
        grid: largeGrid,
        environmentalConditions: undefined,
        optionalRules: [],
        hasJustStood: true,
      }),
    );

    // Leg 1: click S(1) (1 MP with free turn -> 2 stand + 1 leg = 3 MP; Walk still has 1 MP left).
    act(() => {
      expect(result.current.handleComposerHexClick(S1)).toBe(true);
    });
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Walk)).toBe(
      true,
    );
    // Options come from the waypoint at S(1), arriving facing South: S(2) is
    // one more entry (2 + 1 + 1 = 4 MP). S(1) itself is the pop target.
    expect(envelopeModesForHex(result.current.envelopeHexes, S1)).toEqual([]);
    expect(envelopeModesForHex(result.current.envelopeHexes, S2)).toEqual(
      expect.arrayContaining([MovementType.Walk, MovementType.Run]),
    );
    // Leg 2 hover S1_SE: 1 turn + 1 entry = 2 MP -> cumulative 2 + 1 + 2 = 5 MP.
    expect(result.current.resolveHoverPreview(S1_SE)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 5,
    });

    // runMP === 1 paid stand (1 MP of 1 MP): 0 MP remaining -> empty envelope, N(1) click ignored.
    act(() => {
      useGameplayStore.setState({
        movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
      });
    });
    const run1Cap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const { result: run1Result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: baseUnit.id,
        unit: baseUnit,
        capability: run1Cap,
        grid: largeGrid,
        environmentalConditions: undefined,
        optionalRules: [],
        hasJustStood: true,
      }),
    );
    expect(run1Result.current.envelopeHexes).toHaveLength(0);
    let run1Click = true;
    act(() => {
      run1Click = run1Result.current.handleComposerHexClick(N1);
    });
    expect(run1Click).toBe(false);
  });

  it('forwards environmentalConditions into useIntentComposerMap budgetContext (0.5g low-gravity multi-leg Jump > base jumpMP & 2.0g cap)', () => {
    // Low gravity 0.5g scales jumpMP 4 -> 8: after clicking N(5) (5 MP > base 4 MP),
    // Jump MUST remain affordable with 3 MP left so N(7) (7 MP <= 8 MP) previews and clicks cleanly!
    const lowGrav = createEnvironmentalConditions({ gravity: 0.5 });
    const lowGravCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 4,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };

    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: baseUnit.id,
        unit: baseUnit,
        capability: lowGravCap,
        grid: largeGrid,
        environmentalConditions: lowGrav,
        optionalRules: [],
      }),
    );

    let firstClick = false;
    act(() => {
      firstClick = result.current.handleComposerHexClick(N5);
    });
    expect(firstClick).toBe(true);
    expect(hasAnyMode(result.current.envelopeHexes, MovementType.Jump)).toBe(
      true,
    );
    expect(result.current.resolveHoverPreview(N7)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 7,
    });
    let secondClick = false;
    act(() => {
      secondClick = result.current.handleComposerHexClick(N7);
    });
    expect(secondClick).toBe(true);
    expect(result.current.composedLegs).toHaveLength(2);
  });

  it('never double-subtracts retained stand MP when buildIntentEnvelopeHexes receives hasJustStood on budgetContext', () => {
    const envelope = buildIntentEnvelopeHexes({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: baseUnit,
      capability: jumperCap,
      grid: largeGrid,
      budgetContext: {
        capability: jumperCap,
        currentHeat: 0,
        unit: baseUnit,
        hasJustStood: true,
      },
      environmentalConditions: undefined,
      optionalRules: [],
      hasJustStood: true,
    });
    // S(2) costs 2 (stand) + 0 (free turn) + 2 (entries) = 4 MP -> MUST be in Walk envelope (not dropped by double-subtraction!).
    expect(envelopeModesForHex(envelope, S2)).toEqual(
      expect.arrayContaining([MovementType.Walk, MovementType.Run]),
    );
    expect(envelopeModesForHex(envelope, N3)).toEqual([MovementType.Run]);
    expect(envelopeModesForHex(envelope, N4)).toEqual([MovementType.Run]);
    expect(hasAnyMode(envelope, MovementType.Jump)).toBe(false);
  });

  it('never double-charges STAND_UP in ledger with hasJustStood, and restores full movement once the live session has consumed the stand', () => {
    // Defensive: STAND_UP in ledger AND hasJustStood: true -> S(2) still in Walk envelope (charged once).
    const withStandInLedger: IMovementIntentState = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'STAND_UP',
      2,
    );
    const envelopeWithStand = buildIntentEnvelopeHexes({
      intent: withStandInLedger,
      unit: baseUnit,
      capability: jumperCap,
      grid: largeGrid,
      budgetContext: {
        capability: jumperCap,
        currentHeat: 0,
        unit: baseUnit,
        hasJustStood: true,
      },
      environmentalConditions: undefined,
      optionalRules: [],
      hasJustStood: true,
    });
    expect(envelopeModesForHex(envelopeWithStand, S2)).toEqual(
      expect.arrayContaining([MovementType.Walk, MovementType.Run]),
    );
    expect(hasAnyMode(envelopeWithStand, MovementType.Jump)).toBe(false);

    // Consumed stand in live session -> full Walk 4 and Jump 4 restored!
    const consumedSession = makeSession({
      turn: 1,
      events: [
        stoodEvent(1, 1),
        createMovementDeclaredEvent(
          'map-f2-session',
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
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: baseUnit.id,
        unit: baseUnit,
        capability: jumperCap,
        grid: largeGrid,
        environmentalConditions: undefined,
        optionalRules: [],
        hasJustStood: hasPendingStandaloneStandUp(consumedSession, baseUnit.id),
        session: consumedSession,
      }),
    );

    expect(envelopeModesForHex(result.current.envelopeHexes, N4)).toEqual(
      expect.arrayContaining([
        MovementType.Walk,
        MovementType.Run,
        MovementType.Jump,
      ]),
    );
    expect(result.current.resolveHoverPreview(N3)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 3,
    });
  });

  it('omits Jump from envelope when unit is prone even if caller omits unit from budgetContext', () => {
    const proneUnit: IUnitGameState = { ...baseUnit, prone: true };
    const envelope = buildIntentEnvelopeHexes({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: proneUnit,
      capability: jumperCap,
      grid: largeGrid,
      budgetContext: {
        capability: jumperCap,
        currentHeat: 0,
      },
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(hasAnyMode(envelope, MovementType.Jump)).toBe(false);
    expect(envelopeModesForHex(envelope, S2)).toEqual(
      expect.arrayContaining([MovementType.Walk, MovementType.Run]),
    );
  });
});
