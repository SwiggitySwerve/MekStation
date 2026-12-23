/**
 * Focused hook & UI movement preview regression tests for Phase 2 F2:
 * verifies that `useGameMovementPlanning` and `useIntentComposerMap` propagate
 * same-phase standalone `UnitStood` (`hasJustStood` + retained paid stand MP)
 * and environmental Jump scaling identically to commit validation.
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';

import { INITIAL_MOVEMENT_INTENT_STATE } from '@/lib/battle-session/planning/movementIntent';
import {
  deriveBaseMovementRangeHexes,
  deriveHoveredMovementProjection,
} from '@/lib/battle-session/planning/movementRange';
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

import { useGameMovementPlanning } from '../useGameMovementPlanning';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const N3: IHexCoordinate = { q: 0, r: -3 };
const N4: IHexCoordinate = { q: 0, r: -4 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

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
  lockState: LockState.Pending,
};

function buildSession(params: {
  readonly unitState?: IUnitGameState;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  const unitState = params.unitState ?? baseUnit;
  const turn = params.turn ?? 1;
  return {
    id: 'test-game',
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
        id: unitState.id,
        name: 'Marauder',
        side: GameSide.Player,
        unitRef: 'marauder',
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
      gameId: 'test-game',
      initiativeWinner: GameSide.Player,
      firstMover: GameSide.Player,
      activationIndex: 0,
      units: { [unitState.id]: unitState },
      turnEvents: params.events ?? [],
    },
  };
}

describe('F2: useGameMovementPlanning standalone UnitStood preview & intent composer parity', () => {
  const clearGrid = createHexGrid({ radius: 6 });
  const capability: IMovementCapability = {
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

  it('projects free pre-step turns, retained 2 MP stand cost, Jump block, and post-first-step turns after standalone UnitStood', () => {
    const stoodEvent = createUnitStoodEvent(
      'test-game',
      1,
      1,
      GamePhase.Movement,
      baseUnit.id,
      8,
      5,
    );
    const session = buildSession({ events: [stoodEvent] });
    const interactiveSession = {
      getMovementCapability: () => capability,
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    const { result } = renderHook(() =>
      useGameMovementPlanning({
        session,
        interactiveSession: interactiveSession as never as InteractiveSession,
        selectedUnitId: baseUnit.id,
        phase: GamePhase.Movement,
        handleInteractiveHexClick: () => undefined,
      }),
    );

    // S(1): 2 (paid stand) + 0 (free 180° turn) + 1 (entry) = 3 MP (Walk).
    const s1Hover = result.current.resolveMovementHover(S1);
    expect(s1Hover.hoverUnreachable).toBe(false);
    expect(s1Hover.hoverMpCost).toBe(3);

    // S(2): 2 (paid stand) + 0 (free 180° turn) + 2 (entries) = 4 MP (Walk).
    const s2Hover = result.current.resolveMovementHover(S2);
    expect(s2Hover.hoverUnreachable).toBe(false);
    expect(s2Hover.hoverMpCost).toBe(4);
    expect(s2Hover.hoverMovementInfo?.movementType).toBe(MovementType.Walk);

    // N(3): 2 (paid stand) + 3 (entries) = 5 MP (exceeds Walk 4, requires Run 6; Jump blocked!).
    const n3Hover = result.current.resolveMovementHover(N3);
    expect(n3Hover.hoverUnreachable).toBe(false);
    expect(n3Hover.hoverMpCost).toBe(5);
    expect(n3Hover.hoverMovementInfo?.movementType).toBe(MovementType.Run);

    // Jump must NOT be offered in the envelope after standing up this turn.
    const anyJumpOption = n3Hover.movementRange.some((rangeHex) =>
      (rangeHex.movementModeOptions ?? [rangeHex]).some(
        (opt) => opt.movementType === MovementType.Jump && opt.reachable,
      ),
    );
    expect(anyJumpOption).toBe(false);

    // Click S(1) as first waypoint -> leg costs 1 MP (free turn), then hover S1_SE
    // which turns 1 hexside after entering S(1): leg 2 costs 1 (turn) + 1 (entry) = 2 MP,
    // cumulative = 2 (stand) + 1 (leg 1) + 2 (leg 2) = 5 MP!
    act(() => result.current.handleHexClick(S1));
    expect(result.current.composedLegs).toHaveLength(1);
    expect(result.current.composedLegs[0].mpCost).toBe(1);

    const secondLegHover = result.current.resolveMovementHover(S1_SE);
    expect(secondLegHover.hoverUnreachable).toBe(false);
    expect(secondLegHover.hoverMpCost).toBe(5);
  });

  it('does NOT grant free turns or reserve stand MP once UnitStood is from a prior turn or consumed by MovementDeclared', () => {
    const prevTurnStand = createUnitStoodEvent(
      'test-game',
      1,
      1,
      GamePhase.Movement,
      baseUnit.id,
      8,
      5,
    );
    const turn2Session = buildSession({
      turn: 2,
      events: [prevTurnStand],
    });
    const interactiveSession = {
      getMovementCapability: () => ({
        ...capability,
        jumpMP: 0,
      }),
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    const { result } = renderHook(() =>
      useGameMovementPlanning({
        session: turn2Session,
        interactiveSession: interactiveSession as never as InteractiveSession,
        selectedUnitId: baseUnit.id,
        phase: GamePhase.Movement,
        handleInteractiveHexClick: () => undefined,
      }),
    );

    // Without active hasJustStood: S(1) costs 3 (turn) + 1 (entry) = 4 MP; N(3) costs 3 MP (Walk).
    expect(result.current.resolveMovementHover(S1).hoverMpCost).toBe(4);
    expect(result.current.resolveMovementHover(N3).hoverMpCost).toBe(3);

    // Same-turn UnitStood followed by MovementDeclared is also consumed.
    const sameTurnConsumed = buildSession({
      turn: 1,
      events: [
        prevTurnStand,
        createMovementDeclaredEvent(
          'test-game',
          2,
          1,
          baseUnit.id,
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
    const { result: consumedResult } = renderHook(() =>
      useGameMovementPlanning({
        session: sameTurnConsumed,
        interactiveSession: interactiveSession as never as InteractiveSession,
        selectedUnitId: baseUnit.id,
        phase: GamePhase.Movement,
        handleInteractiveHexClick: () => undefined,
      }),
    );
    expect(consumedResult.current.resolveMovementHover(S1).hoverMpCost).toBe(4);
    expect(consumedResult.current.resolveMovementHover(N3).hoverMpCost).toBe(3);
  });

  it('reflects high-gravity Jump scaling in useGameMovementPlanning hover and envelope', () => {
    const highGrav = createEnvironmentalConditions({ gravity: 1.5 });
    const jumperCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 5,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const session = buildSession({ environmentalConditions: highGrav });
    const interactiveSession = {
      getMovementCapability: () => jumperCap,
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    const { result } = renderHook(() =>
      useGameMovementPlanning({
        session,
        interactiveSession: interactiveSession as never as InteractiveSession,
        selectedUnitId: baseUnit.id,
        phase: GamePhase.Movement,
        handleInteractiveHexClick: () => undefined,
      }),
    );

    // High gravity (1.5g) scales jumpMP 5 -> 3: N(3) reachable (3 MP), N(4) unreachable!
    expect(result.current.resolveMovementHover(N3)).toMatchObject({
      hoverUnreachable: false,
      hoverMpCost: 3,
    });
    expect(result.current.resolveMovementHover(N4)).toMatchObject({
      hoverUnreachable: true,
      hoverMpCost: undefined,
    });
  });

  it('forwards hasJustStood through legacy single-mode range and hover helpers consistently with commit', () => {
    const interactiveSession = {
      getMovementCapability: () => capability,
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    const range = deriveBaseMovementRangeHexes({
      interactiveSession: interactiveSession as never as InteractiveSession,
      selectedUnitState: baseUnit,
      capability,
      movementGrid: clearGrid,
      canProjectMovement: true,
      movementType: MovementType.Walk,
      environmentalConditions: undefined,
      optionalRules: [],
      hasJustStood: true,
    });
    const s2Entry = range.find((h) => h.hex.q === S2.q && h.hex.r === S2.r);
    const n3Entry = range.find((h) => h.hex.q === N3.q && h.hex.r === N3.r);
    expect(s2Entry).toMatchObject({ reachable: true, mpCost: 4 });
    expect(n3Entry?.reachable ?? false).toBe(false);

    const hoveredN3 = deriveHoveredMovementProjection({
      hoveredHex: N3,
      interactiveSession: interactiveSession as never as InteractiveSession,
      selectedUnitState: baseUnit,
      capability,
      movementGrid: clearGrid,
      canProjectMovement: true,
      movementType: MovementType.Walk,
      baseMovementRangeLookup: new Map(),
      environmentalConditions: undefined,
      optionalRules: [],
      hasJustStood: true,
    });
    expect(hoveredN3).toMatchObject({
      reachable: false,
      movementInvalidReason: 'InsufficientMP',
      mpCost: 5,
    });
  });
});
