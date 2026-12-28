import { describe, expect, it, beforeEach } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
/**
 * The facing picker prices the picked facing into the composer ledger
 * (row 2.5.27 F2): `handleFacingSelect` stores the turning MP the facing adds
 * past the path end, so the ledger total and budgets match what Lock In charges.
 */
import { useMemo } from 'react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type {
  IEnvironmentalConditions,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';

import {
  INITIAL_MOVEMENT_INTENT_STATE,
  appendWaypointReducer,
  selectLedgerTotalMp,
} from '@/lib/battle-session/planning/movementIntent';
import { deriveHoveredMovementProjection } from '@/lib/battle-session/planning/movementRange';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createHexGrid, placeUnit } from '@/utils/gameplay/hexGrid';
import {
  setHex,
  terrainStringFromFeatures,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { routeLeg } from '@/utils/gameplay/movement/intentRouting';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import { useGameMovementPlanning } from '../useGameMovementPlanning';
import { useIntentComposerMap } from '../useIntentComposerMap';

const grid = createHexGrid({ radius: 6 });
const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
const unit: IUnitGameState = createTacticalMapUnitState({
  id: 'unit-a',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
});

describe('useIntentComposerMap facing picker', () => {
  const renderPicker = () =>
    renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit,
        capability,
        grid,
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

  beforeEach(() => {
    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: unit.position, facing: unit.facing },
      to: { q: 0, r: -4 },
      mode: MovementType.Walk,
      capability,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
    });
    if (!leg) throw new Error('no leg');
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        leg,
        Facing.North,
      ),
    });
  });

  it('prices a facing past the path end into the ledger (Walk 4 straight, then Northeast: 5)', () => {
    const { result } = renderPicker();

    expect(result.current.finalFacing).toBe(Facing.North);
    act(() => result.current.handleFacingSelect(Facing.Northeast));
    expect(result.current.finalFacing).toBe(Facing.Northeast);

    expect(
      selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
    ).toBe(5);
  });

  it.each([
    [
      'free turns (BattleArmor)',
      unit,
      { ...capability, turnsAreFree: true },
      4,
    ],
    ['a tripod', { ...unit, isTripod: true }, capability, 5],
  ])(
    'prices the picked facing with the unit turn rules: %s',
    (_label, ruledUnit, ruledCapability, ledger) => {
      const { result } = renderHook(() =>
        useIntentComposerMap({
          active: true,
          unitId: unit.id,
          unit: ruledUnit,
          capability: ruledCapability,
          grid,
          environmentalConditions: undefined,
          optionalRules: [],
        }),
      );

      act(() => result.current.handleFacingSelect(Facing.South));

      expect(
        selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
      ).toBe(ledger);
    },
  );

  it('pops one waypoint per Backspace press, leaving chords, held keys, dialogs and handled events alone', () => {
    renderPicker();
    const waypoints = () =>
      useGameplayStore.getState().movementIntent.items.length;
    const before = waypoints();
    expect(before).toBeGreaterThan(0);

    act(() => {
      for (const init of [
        { ctrlKey: true },
        { altKey: true },
        { metaKey: true },
        { repeat: true },
      ]) {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Backspace',
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        );
      }
    });

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }),
      );
    });
    dialog.remove();

    const claim = (event: KeyboardEvent) => event.preventDefault();
    window.addEventListener('keydown', claim, { capture: true });
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Backspace',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    window.removeEventListener('keydown', claim, { capture: true });
    expect(waypoints()).toBe(before);

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }),
      );
    });
    expect(waypoints()).toBe(before - 1);
  });
});

/** Starts a test with an empty movement draft and no plan. */
const resetPlanning = () =>
  useGameplayStore.setState({
    movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
    plannedMovement: null,
  });

const MOONLESS_CONDITIONS = createEnvironmentalConditions({
  light: 'moonless',
});

const N1: IHexCoordinate = { q: 0, r: -1 };
const N2: IHexCoordinate = { q: 0, r: -2 };
const ROUGH_TERRAIN = terrainStringFromFeatures([
  { type: TerrainType.Rough, level: 1 },
]);
const WATER_DEPTH_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

function buildSessionForHook(options: {
  readonly unitState: IUnitGameState;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  return {
    id: 'hook-parity-session',
    createdAt: '',
    updatedAt: '',
    config: {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
      environmentalConditions: options.environmentalConditions,
    },
    units: [
      {
        id: options.unitState.id,
        name: 'Hook Parity Mek',
        side: GameSide.Player,
        unitRef: 'hook-parity-ref',
        pilotRef: 'pilot-a',
        gunnery: 4,
        piloting: 5,
      },
    ],
    events: [],
    currentState: {
      gameId: 'hook-parity-session',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Movement,
      activationIndex: 0,
      units: {
        [options.unitState.id]: options.unitState,
      },
      turnEvents: [],
    },
  };
}

describe('useIntentComposerMap environment, optionalRules, and memo invalidation', () => {
  const N3: IHexCoordinate = { q: 0, r: -3 };
  const mekWalk3: IMovementCapability = {
    walkMP: 3,
    runMP: 3,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };

  beforeEach(resetPlanning);

  it('threads environmentalConditions into hover preview and waypoint clicks and invalidates when changed (MoveStep.java:3344-3350)', () => {
    const { result, rerender } = renderHook(
      ({ env }: { readonly env: IEnvironmentalConditions | undefined }) =>
        useIntentComposerMap({
          active: true,
          unitId: unit.id,
          unit,
          capability: mekWalk3,
          grid,
          environmentalConditions: env,
          optionalRules: [],
        }),
      {
        initialProps: {
          env: undefined as IEnvironmentalConditions | undefined,
        },
      },
    );

    // Daylight: 1 MP per clear hex (MoveStep.java:3293).
    expect(result.current.resolveHoverPreview(N1)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 1,
    });
    expect(result.current.resolveHoverPreview(N2)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 2,
    });

    // Switch to Moonless (+2 MP/hex -> N1 costs 3 MP, N2 costs 6 MP > 3).
    rerender({ env: MOONLESS_CONDITIONS });

    expect(result.current.resolveHoverPreview(N1)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 3,
    });
    expect(result.current.resolveHoverPreview(N2)).toMatchObject({
      unreachable: true,
    });

    // Unreachable click under Moonless must be rejected; reachable click must record 3 MP matching commit.
    let blockedClick = true;
    act(() => {
      blockedClick = result.current.handleComposerHexClick(N2);
    });
    expect(blockedClick).toBe(false);
    expect(
      selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
    ).toBe(0);

    let acceptedClick = false;
    act(() => {
      acceptedClick = result.current.handleComposerHexClick(N1);
    });
    expect(acceptedClick).toBe(true);
    expect(
      selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
    ).toBe(3);

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: N1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      capability: mekWalk3,
      path: [unit.position, N1],
      environmentalConditions: MOONLESS_CONDITIONS,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('threads optionalRules (playtest2) into hover preview and waypoint clicks and invalidates when toggled (MoveStep.java:4091-4103, CoreRulesMovement.java:66-79)', () => {
    const waterGrid = setHex(
      createHexGrid({ radius: 6 }),
      N2,
      WATER_DEPTH_1,
      0,
    );
    const run4Cap: IMovementCapability = {
      walkMP: 2,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };

    const { result, rerender } = renderHook(
      ({ optionalRules }: { readonly optionalRules: readonly string[] }) =>
        useIntentComposerMap({
          active: true,
          unitId: unit.id,
          unit,
          capability: run4Cap,
          grid: waterGrid,
          environmentalConditions: undefined,
          optionalRules,
        }),
      { initialProps: { optionalRules: [] as readonly string[] } },
    );

    // TW rules block Run into water on step 2 (TWRulesMovement.java:70-83).
    expect(result.current.resolveHoverPreview(N3)).toMatchObject({
      unreachable: true,
    });

    // Playtest2 / Core rules allow Meks to Run through water (CoreRulesMovement.java:75-77).
    rerender({ optionalRules: ['playtest2'] });

    expect(result.current.resolveHoverPreview(N3)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });

    let clicked = false;
    act(() => {
      clicked = result.current.handleComposerHexClick(N3);
    });
    expect(clicked).toBe(true);
    expect(
      selectLedgerTotalMp(useGameplayStore.getState().movementIntent),
    ).toBe(4);

    const commit = validateCommittedMovement({
      grid: waterGrid,
      unit,
      to: N3,
      facing: Facing.North,
      movementType: MovementType.Run,
      capability: run4Cap,
      path: [unit.position, N1, N2, N3],
      optionalRules: ['playtest2'],
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 4 });

    // Toggling playtest2 back off invalidates cached legality immediately.
    act(() => {
      useGameplayStore.setState({
        movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
      });
    });
    rerender({ optionalRules: [] });
    expect(result.current.resolveHoverPreview(N3)).toMatchObject({
      unreachable: true,
    });
  });

  it('synchronously invalidates the route cache during render when grid changes (matching useGameplayLayoutHover render-time useMemo)', () => {
    const clearGrid = createHexGrid({ radius: 6 });
    const roughGrid = setHex(
      createHexGrid({ radius: 6 }),
      N1,
      ROUGH_TERRAIN,
      0,
    );
    const occupiedGrid = placeUnit(createHexGrid({ radius: 6 }), N1, 'enemy-1');
    const walk2Cap: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };

    // Mirrors GameplayLayout.hover.ts:36-41: ownHoveredHex starts null on mount,
    // user hovers N1 (populating the route cache after mount), then grid updates
    // and useMemo calls resolveHoverPreview(N1) DURING render before useEffect runs.
    const { result, rerender } = renderHook(
      ({
        activeGrid,
        hoveredHex,
      }: {
        readonly activeGrid: IHexGrid;
        readonly hoveredHex: IHexCoordinate | null;
      }) => {
        const composer = useIntentComposerMap({
          active: true,
          unitId: unit.id,
          unit,
          capability: walk2Cap,
          grid: activeGrid,
          environmentalConditions: undefined,
          optionalRules: [],
        });
        const { resolveHoverPreview } = composer;
        return useMemo(
          () => resolveHoverPreview(hoveredHex),
          [resolveHoverPreview, hoveredHex],
        );
      },
      {
        initialProps: {
          activeGrid: clearGrid,
          hoveredHex: null as IHexCoordinate | null,
        },
      },
    );

    rerender({ activeGrid: clearGrid, hoveredHex: N1 });
    expect(result.current).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 1,
    });

    // Terrain at N1 changes to Rough (+1 MP -> total 2 MP): render-time hover must NOT read stale 1 MP cache.
    rerender({ activeGrid: roughGrid, hoveredHex: N1 });
    expect(result.current).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 2,
    });

    // Another unit moves onto N1: render-time hover must immediately report unreachable.
    rerender({ activeGrid: occupiedGrid, hoveredHex: N1 });
    expect(result.current).toMatchObject({
      unreachable: true,
    });
  });
});

describe('useGameMovementPlanning hover projection, environment, and live capability parity', () => {
  beforeEach(resetPlanning);

  it('threads environmentalConditions into deriveHoveredMovementProjection and composer hoverMovementInfo', () => {
    const walk2Cap: IMovementCapability = {
      walkMP: 2,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const clearGrid = createHexGrid({ radius: 6 });
    const session = buildSessionForHook({
      unitState: { ...unit, lockState: LockState.Planning },
      environmentalConditions: MOONLESS_CONDITIONS,
    });
    const interactiveSession = {
      getMovementCapability: () => walk2Cap,
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    // Direct helper: under Moonless (+2 MP/hex), Walk 2 cannot reach N1 (cost 3 MP).
    const directHover = deriveHoveredMovementProjection({
      hoveredHex: N1,
      interactiveSession: interactiveSession as never as InteractiveSession,
      selectedUnitState: session.currentState.units[unit.id],
      capability: walk2Cap,
      movementGrid: clearGrid,
      canProjectMovement: true,
      movementType: MovementType.Walk,
      baseMovementRangeLookup: new Map(),
      environmentalConditions: MOONLESS_CONDITIONS,
      optionalRules: [],
    });
    expect(directHover?.reachable).toBe(false);

    // Through useGameMovementPlanning:
    // - N1 (3 MP under Moonless) is reachable by Run (4 MP) -> composer hoverMpCost=3 and hoverMovementInfo reflects Run.
    // - N2 (6 MP under Moonless) is unreachable -> hoverUnreachable=true and hoverMovementInfo.reachable=false (not daylight reachable!).
    const { result } = renderHook(() =>
      useGameMovementPlanning({
        session,
        interactiveSession: interactiveSession as never as InteractiveSession,
        selectedUnitId: unit.id,
        phase: GamePhase.Movement,
        handleInteractiveHexClick: () => undefined,
      }),
    );

    const n1Hover = result.current.resolveMovementHover(N1);
    expect(n1Hover.hoverUnreachable).toBe(false);
    expect(n1Hover.hoverMpCost).toBe(3);
    expect(n1Hover.hoverMovementInfo?.reachable).toBe(true);
    expect(n1Hover.hoverMovementInfo?.movementType).toBe(MovementType.Run);

    const n2Hover = result.current.resolveMovementHover(N2);
    expect(n2Hover.hoverUnreachable).toBe(true);
    expect(n2Hover.hoverMpCost).toBeUndefined();
    expect(n2Hover.hoverMovementInfo?.reachable).toBe(false);
  });

  it('refreshes live runtime capability when session unit state converts on the same interactiveSession instance', () => {
    const clearGrid = createHexGrid({ radius: 6 });
    const baseLamCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 5,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
      unitHeightProfile: { kind: 'lam', standingHeight: 2 },
    };

    let currentSession = buildSessionForHook({
      unitState: {
        ...unit,
        lockState: LockState.Planning,
        conversionMode: 'fighter',
      },
    });
    // Mirrors InteractiveSession.accessors.ts:45-55: same instance resolves against live session state.
    const interactiveSession = {
      getMovementCapability: (id: string) => {
        const liveUnit = currentSession.currentState.units[id];
        return liveUnit
          ? (resolveRuntimeMovementCapability(liveUnit, baseLamCapability) ??
              baseLamCapability)
          : baseLamCapability;
      },
      getGrid: () => clearGrid,
    } satisfies Pick<InteractiveSession, 'getMovementCapability' | 'getGrid'>;

    const { result, rerender } = renderHook(
      ({ session }: { readonly session: IGameSession }) =>
        useGameMovementPlanning({
          session,
          interactiveSession: interactiveSession as never as InteractiveSession,
          selectedUnitId: unit.id,
          phase: GamePhase.Movement,
          handleInteractiveHexClick: () => undefined,
        }),
      { initialProps: { session: currentSession } },
    );

    // Grounded LAM fighter: floor(5/2) = 2 MP, jumpMP = 0.
    expect(result.current.capability).toMatchObject({
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'wheeled',
    });

    // Convert back to BattleMech on the same interactiveSession instance.
    currentSession = buildSessionForHook({
      unitState: {
        ...unit,
        lockState: LockState.Planning,
        conversionMode: 'mek',
      },
    });
    rerender({ session: currentSession });

    expect(result.current.capability).toMatchObject({
      walkMP: 5,
      runMP: 8,
      jumpMP: 5,
      movementMode: 'walk',
    });
  });
});

describe('useIntentComposerMap steps', () => {
  beforeEach(() => {
    useGameplayStore.setState({
      movementIntent: INITIAL_MOVEMENT_INTENT_STATE,
    });
  });

  const plan = (
    board: IHexGrid = grid,
    mover = capability,
    session?: IGameSession,
    { orders = unit, optionalRules = [] as readonly string[] } = {},
  ) =>
    renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit: orders,
        session,
        capability: mover,
        grid: board,
        environmentalConditions: undefined,
        optionalRules,
      }),
    ).result;
  const total = () =>
    selectLedgerTotalMp(useGameplayStore.getState().movementIntent);

  it('walks ahead of the drafted facing, and Undo takes one hex back', () => {
    const map = plan();
    act(() => map.current.handleFacingSelect(Facing.Northeast));
    act(() => map.current.steps.take('forward'));
    expect(map.current.lastWaypointHex).toEqual({ q: 1, r: -1 });
    expect(map.current.finalFacing).toBe(Facing.Northeast);
    expect(total()).toBe(2);
    act(() => map.current.steps.take('forward'));
    expect(map.current.lastWaypointHex).toEqual({ q: 2, r: -2 });
    expect(total()).toBe(3);
    act(() => map.current.handleBackspace());
    expect(map.current.lastWaypointHex).toEqual({ q: 1, r: -1 });
    expect(map.current.finalFacing).toBe(Facing.Northeast);
    expect(total()).toBe(2);
  });

  it('backs away from the drafted facing and leaves the map walking ahead', () => {
    const map = plan();
    act(() => map.current.handleFacingSelect(Facing.Northeast));
    act(() => map.current.steps.take('backward'));
    expect(map.current.lastWaypointHex).toEqual({ q: -1, r: 1 });
    expect(map.current.finalFacing).toBe(Facing.Northeast);
    expect(total()).toBe(2);
    const { movementIntent } = useGameplayStore.getState();
    expect(movementIntent.backward ?? false).toBe(false);
    expect(map.current.composedLegs.map((leg) => leg.backward)).toEqual([true]);
  });

  it('refuses a hex it could only reach the long way round', () => {
    // Four levels straight up, or two and two over the slope beside it.
    const hill = setHex(
      setHex(grid, { q: 0, r: -1 }, 'clear', 4),
      { q: 1, r: -1 },
      'clear',
      2,
    );
    const map = plan(hill, { walkMP: 12, runMP: 18, jumpMP: 0 });
    act(() => {
      map.current.handleComposerHexClick({ q: 0, r: -1 });
    });
    expect(map.current.composedLegs[0].path).toHaveLength(2);
    act(() => map.current.handleBackspace());
    expect(map.current.steps.can).toEqual({ forward: false, backward: true });
    act(() => map.current.steps.take('forward'));
    expect(map.current.composedLegs).toHaveLength(0);
  });

  it('stops when the movement is spent, and never runs backwards', () => {
    const map = plan(grid, { walkMP: 1, runMP: 2, jumpMP: 0 });
    act(() => map.current.steps.take('backward'));
    expect(map.current.steps.can.backward).toBe(false);
    act(() => map.current.handleBackspace());
    act(() => map.current.steps.take('forward'));
    expect(map.current.steps.can.forward).toBe(true);
    act(() => map.current.steps.take('forward'));
    expect(map.current.steps.can.forward).toBe(false);
  });

  it.each([
    ['GO_PRONE', 1],
    ['HULL_DOWN', 2],
  ] as const)(
    'runs to a hex the walk cannot pay for when %s was ordered first',
    (posture, mpCost) => {
      // Two levels up: 3 MP. Walking 3 leaves too little beside the posture.
      const rise = setHex(grid, { q: 0, r: -1 }, 'clear', 2);
      const map = plan(
        rise,
        { walkMP: 3, runMP: 5, jumpMP: 0, unitHeight: 1 },
        buildSessionForHook({ unitState: unit }),
      );
      act(() => useGameplayStore.getState().addPostureAction(posture, mpCost));
      expect(map.current.budgetOptions?.map(({ mode }) => mode)).toEqual([
        MovementType.Walk,
      ]);
      expect(
        map.current.envelopeHexes.some(
          ({ hex }) => hex.q === 0 && hex.r === -1,
        ),
      ).toBe(true);
      expect(map.current.steps.can.forward).toBe(true);
      act(() => map.current.steps.take('forward'));
      expect(map.current.lastWaypointHex).toEqual({ q: 0, r: -1 });
      expect(map.current.budgetOptions).toContainEqual(
        expect.objectContaining({ mode: MovementType.Run, affordable: true }),
      );
    },
  );

  it('prices Hull Down from the feet on the way of a unit that lies prone', () => {
    const prone = { ...unit, prone: true };
    const map = plan(
      grid,
      { walkMP: 3, runMP: 5, jumpMP: 0, unitHeight: 1 },
      buildSessionForHook({ unitState: prone }),
      { orders: prone },
    );
    // 1 MP where it lies. On the way: up 2, a hex 1, hull down 2.
    act(() => useGameplayStore.getState().addPostureAction('HULL_DOWN', 1));
    const hexes = map.current.envelopeHexes.map(({ hex }) => hex.r);
    expect(hexes).toContain(-1);
    expect(hexes).not.toContain(-2);
    act(() => map.current.steps.take('forward'));
    expect(map.current.budgetOptions).toContainEqual(
      expect.objectContaining({ mode: MovementType.Run, affordable: true }),
    );
  });

  it('offers a sprint to where the unit then goes prone', () => {
    const optionalRules = ['tacops_sprint'];
    const session = buildSessionForHook({ unitState: unit });
    const map = plan(
      grid,
      {
        walkMP: 2,
        runMP: 3,
        jumpMP: 0,
        unitHeight: 1,
        movementHeatProfile: 'mek',
      },
      { ...session, config: { ...session.config, optionalRules } },
      { optionalRules },
    );
    act(() => useGameplayStore.getState().addPostureAction('GO_PRONE', 1));
    // A run of 3 pays for two hexes and the drop; a sprint of 4 for three.
    expect(map.current.envelopeHexes.map(({ hex }) => hex.r)).toContain(-3);
  });
});
