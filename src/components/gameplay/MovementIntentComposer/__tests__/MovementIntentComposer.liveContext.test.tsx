/**
 * Live UI integration & user-boundary regression tests for Phase 2 F2:
 * proves that `GameplayLayout` -> `TacticalActionDock` -> `MovementIntentComposer`
 * forwards actual `environmentalConditions`, `unit`, `session`, and current
 * paid standalone stand-up status into budget chips, CostLedger, BudgetResolver,
 * and PosturePalette without double-charging stand MP.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701`
 * - `megamek/src/megamek/common/moves/StartJumpStep.java:61`
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameSession,
  ILocomotionLeg,
  IMovementCapability,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
} from '@/lib/battle-session/planning/movementIntent';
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
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';

const ORIGIN = { q: 0, r: 0 };

const jumperCapability: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

function makeLeg(hexCount: number, mpCost = hexCount): ILocomotionLeg {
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

function makeSession(params: {
  readonly unit?: IUnitGameState;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  const unit = params.unit ?? makeUnit();
  const turn = params.turn ?? 1;
  return {
    id: 'live-composer-session',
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
      gameId: 'live-composer-session',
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
    'live-composer-session',
    seq,
    turn,
    GamePhase.Movement,
    'unit-a',
    8,
    5,
  );
}

function makeCommandContext(
  capability: IMovementCapability,
  unit: IUnitGameState,
  overrides: Partial<ITacticalCommandContext> = {},
): ITacticalCommandContext {
  return {
    activeUnitId: unit.id,
    selectedUnitId: unit.id,
    targetUnitId: null,
    hoveredHex: null,
    phase: GamePhase.Movement,
    canAct: true,
    activeUnitProne: unit.prone ?? false,
    activeUnitHullDown: unit.hullDown ?? false,
    activeUnitHeat: unit.heat,
    movementCapability: capability,
    ...overrides,
  };
}

function makeInteractiveSessionPort(
  capability: IMovementCapability,
  session: IGameSession,
): IGameplaySessionPort & IGameplaySessionIntents {
  const grid = createHexGrid({ radius: 6 });
  return {
    getGrid: () => grid,
    getMovementCapability: () => capability,
    getSession: () => session,
    isGameOver: () => false,
  } as unknown as IGameplaySessionPort & IGameplaySessionIntents;
}

function renderGameplayLayoutWithComposer(params: {
  readonly session: IGameSession;
  readonly capability?: IMovementCapability;
}) {
  const capability = params.capability ?? jumperCapability;
  const interactiveSession = makeInteractiveSessionPort(
    capability,
    params.session,
  );
  return render(
    <GameplayLayout
      session={params.session}
      selectedUnitId="unit-a"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={createDemoWeapons()}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      playerSide={GameSide.Player}
      interactiveSession={interactiveSession}
      intentComposer={{
        composerActive: true,
        composedLegs: [],
        lastWaypointHex: null,
        onPopLastWaypoint: jest.fn(),
        onFacingSelect: jest.fn(),
      }}
    />,
  );
}

describe('GameplayLayout -> MovementIntentComposer live context wiring', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('forwards live session environmentalConditions into budget chips and resolver (high gravity, and gravity zeroing Jump)', () => {
    // 4-hex composed leg: at 1.0g Jump (5 MP) fits; at 1.5g Jump scales 5 -> 3 MP (over by 1, omitted from resolver).
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        makeLeg(4, 4),
        Facing.North,
      ),
    });

    const highGravSession = makeSession({
      environmentalConditions: createEnvironmentalConditions({ gravity: 1.5 }),
    });
    const { rerender } = renderGameplayLayoutWithComposer({
      session: highGravSession,
      capability: jumperCapability,
    });

    expect(screen.getByTestId('ledger-budget-jump')).toHaveAttribute(
      'data-budget-mp',
      '3',
    );
    expect(screen.getByTestId('ledger-budget-jump')).toHaveAttribute(
      'data-budget-affordability',
      'over',
    );
    expect(screen.getByTestId('ledger-budget-jump')).toHaveTextContent(
      'Jump 3 (over by 1)',
    );
    expect(screen.queryByTestId('budget-option-jump')).not.toBeInTheDocument();
    // Gravity slows walking too: the same leg now takes a run.
    expect(screen.queryByTestId('budget-option-walk')).not.toBeInTheDocument();
    expect(screen.getByTestId('budget-option-run')).toBeInTheDocument();

    // Gravity reducing jumpMP 2 -> 0 omits Jump chip and Jump option completely.
    const weakJumper: IMovementCapability = {
      ...jumperCapability,
      jumpMP: 2,
    };
    const crushingSession = makeSession({
      environmentalConditions: createEnvironmentalConditions({
        gravity: 4,
      }),
    });
    rerender(
      <GameplayLayout
        session={crushingSession}
        selectedUnitId="unit-a"
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
        isPlayerTurn={true}
        unitWeapons={createDemoWeapons()}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        pilotNames={createDemoPilotNames()}
        heatSinks={createDemoHeatSinks()}
        unitSpas={createDemoUnitSpas()}
        playerSide={GameSide.Player}
        interactiveSession={makeInteractiveSessionPort(
          weakJumper,
          crushingSession,
        )}
        intentComposer={{
          composerActive: true,
          composedLegs: [],
          lastWaypointHex: null,
          onPopLastWaypoint: jest.fn(),
          onFacingSelect: jest.fn(),
        }}
      />,
    );

    expect(screen.queryByTestId('ledger-budget-jump')).not.toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-jump')).not.toBeInTheDocument();
  });

  it('forwards live pending standalone UnitStood into GameplayLayout budget chips, paid ledger row, Forced Run, and Jump omission', () => {
    const stoodSession = makeSession({
      turn: 1,
      events: [stoodEvent(1)],
    });

    renderGameplayLayoutWithComposer({
      session: stoodSession,
      capability: jumperCapability,
    });

    // Empty composition with paid 2 MP standalone stand:
    // Ledger shows non-removable Stand Up (paid) 2 MP, total 2 MP, Walk 4 (2 left), Run 6 (4 left), Jump omitted.
    expect(screen.getByTestId('ledger-row-paid-stand-up')).toHaveTextContent(
      'Stand Up (paid)',
    );
    expect(screen.getByTestId('ledger-row-paid-stand-up')).toHaveAttribute(
      'data-ledger-row-mp',
      '2',
    );
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '2 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 4 (2 left)',
    );
    expect(screen.getByTestId('ledger-budget-run')).toHaveTextContent(
      'Run 6 (4 left)',
    );
    expect(screen.queryByTestId('ledger-budget-jump')).not.toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-jump')).not.toBeInTheDocument();

    // Compose a 3-hex leg (2 paid stand + 3 leg = 5 MP): Walk over by 1, Run forced with 1 left, Jump still omitted.
    act(() => {
      useGameplayStore.setState({
        movementIntent: appendWaypointReducer(
          INITIAL_MOVEMENT_INTENT_STATE,
          makeLeg(3, 3),
          Facing.North,
        ),
      });
    });
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '5 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveAttribute(
      'data-budget-affordability',
      'over',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 4 (over by 1)',
    );
    expect(screen.getByTestId('ledger-budget-run')).toHaveTextContent(
      'Run 6 (1 left)',
    );
    expect(screen.getByTestId('budget-forced-badge-run')).toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-walk')).not.toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-jump')).not.toBeInTheDocument();

    // Overspent 5-hex leg (2 paid stand + 5 leg = 7 > Run 6): over-budget flag & Lock-In blocked.
    act(() => {
      useGameplayStore.setState({
        movementIntent: appendWaypointReducer(
          INITIAL_MOVEMENT_INTENT_STATE,
          makeLeg(5, 5),
          Facing.North,
        ),
      });
    });
    expect(
      screen.getByTestId('movement-cost-ledger-recompute-flag'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('movement-lock-in-btn')).toBeDisabled();
  });

  it('restores normal budgets when UnitStood was consumed in live session and still omits Jump when re-proned by UnitFell', () => {
    const consumedSession = makeSession({
      turn: 1,
      events: [
        stoodEvent(1, 1),
        createMovementDeclaredEvent(
          'live-composer-session',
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
    const { rerender } = renderGameplayLayoutWithComposer({
      session: consumedSession,
      capability: jumperCapability,
    });

    expect(
      screen.queryByTestId('ledger-row-paid-stand-up'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '0 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 4 (4 left)',
    );
    expect(screen.getByTestId('ledger-budget-jump')).toHaveTextContent(
      'Jump 5 (5 left)',
    );

    // Re-prone after UnitFell: no retained stand MP before composing STAND_UP, Jump omitted while prone.
    const fellSession = makeSession({
      turn: 1,
      unit: makeUnit({ prone: true }),
      events: [
        stoodEvent(1, 1),
        createUnitFellEvent(
          'live-composer-session',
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
    rerender(
      <GameplayLayout
        session={fellSession}
        selectedUnitId="unit-a"
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
        isPlayerTurn={true}
        unitWeapons={createDemoWeapons()}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        pilotNames={createDemoPilotNames()}
        heatSinks={createDemoHeatSinks()}
        unitSpas={createDemoUnitSpas()}
        playerSide={GameSide.Player}
        interactiveSession={makeInteractiveSessionPort(
          jumperCapability,
          fellSession,
        )}
        intentComposer={{
          composerActive: true,
          composedLegs: [],
          lastWaypointHex: null,
          onPopLastWaypoint: jest.fn(),
          onFacingSelect: jest.fn(),
        }}
      />,
    );

    expect(
      screen.queryByTestId('ledger-row-paid-stand-up'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '0 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 4 (4 left)',
    );
    expect(screen.queryByTestId('ledger-budget-jump')).not.toBeInTheDocument();
  });
});

describe('MovementIntentComposer user-boundary invariants', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  function composerContext(
    overrides: Partial<IMovementComposerContext> = {},
  ): IMovementComposerContext {
    const unit = overrides.unit ?? makeUnit();
    const capability = overrides.capability ?? jumperCapability;
    return {
      active: true,
      capability,
      unit,
      commandContext: makeCommandContext(capability, unit),
      startHex: ORIGIN,
      startFacing: Facing.North,
      movementHeatProfile: capability.movementHeatProfile,
      ...overrides,
    };
  }

  it('never double-charges STAND_UP when already in ledger alongside hasJustStood, and overrides stale hasJustStood via live session', () => {
    // 1. STAND_UP already in ledger + hasJustStood: true -> single 2 MP charge, no duplicate paid row, Jump omitted.
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        addPostureActionReducer(INITIAL_MOVEMENT_INTENT_STATE, 'STAND_UP', 2),
        makeLeg(2, 2),
        Facing.North,
      ),
    });

    const { rerender } = render(
      <MovementIntentComposer
        context={composerContext({ hasJustStood: true })}
      />,
    );

    expect(
      screen.queryByTestId('ledger-row-paid-stand-up'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '4 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveAttribute(
      'data-budget-affordability',
      'exhausted',
    );
    expect(screen.queryByTestId('ledger-budget-jump')).not.toBeInTheDocument();

    // 2. Prior-turn UnitStood + stale hasJustStood: true -> live session overrides stale flag.
    act(() => {
      useGameplayStore.setState({
        movementIntent: appendWaypointReducer(
          INITIAL_MOVEMENT_INTENT_STATE,
          makeLeg(3, 3),
          Facing.North,
        ),
      });
    });
    const turn2Session = makeSession({
      turn: 2,
      events: [stoodEvent(1)],
    });
    rerender(
      <MovementIntentComposer
        context={composerContext({
          session: turn2Session,
          hasJustStood: true,
        })}
      />,
    );

    expect(
      screen.queryByTestId('ledger-row-paid-stand-up'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '3 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 4 (1 left)',
    );
    expect(screen.getByTestId('ledger-budget-jump')).toHaveTextContent(
      'Jump 5 (2 left)',
    );
  });

  it('clears a pending Jump pick immediately when environmentalConditions or stand-up status makes Jump unaffordable', () => {
    const commitSpy = jest.fn();
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        makeLeg(4, 4),
        Facing.North,
      ),
      commitComposedMovement: commitSpy,
    });

    const { rerender } = render(
      <MovementIntentComposer context={composerContext()} />,
    );

    // Pick Jump at 1.0g (5 MP >= 4 MP): Lock-In enables.
    fireEvent.click(screen.getByTestId('budget-option-jump'));
    expect(screen.getByTestId('movement-lock-in-btn')).toBeEnabled();

    // High gravity 1.5g drops Jump to 3 MP < 4 MP: Jump option vanishes, Lock-In disables immediately.
    rerender(
      <MovementIntentComposer
        context={composerContext({
          environmentalConditions: createEnvironmentalConditions({
            gravity: 1.5,
          }),
        })}
      />,
    );

    expect(screen.queryByTestId('budget-option-jump')).not.toBeInTheDocument();
    expect(screen.getByTestId('movement-lock-in-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
    expect(commitSpy).not.toHaveBeenCalled();
  });

  it('keeps the picked mode when a turn makes it too expensive and turning back makes it affordable again', () => {
    // A 4 MP path uses all of Walk, so one hexside more leaves only Run.
    useGameplayStore.setState({
      movementIntent: appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        makeLeg(4, 4),
        Facing.North,
      ),
    });
    render(<MovementIntentComposer context={composerContext()} />);
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    const lock = screen.getByTestId('movement-lock-in-btn');
    expect(lock).toBeEnabled();

    act(() => useGameplayStore.getState().setFinalFacing(Facing.Northeast, 1));
    expect(screen.queryByTestId('budget-option-walk')).not.toBeInTheDocument();
    expect(lock).toBeDisabled();

    act(() => useGameplayStore.getState().setFinalFacing(Facing.North, 0));
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(lock).toBeEnabled();
  });

  it('gates PosturePalette remaining MP after paid stand-up and keeps runMP === 1 Stationary lock-in working', () => {
    // Walk 2 / Run 3 / Jump 4 Mek after standalone stand (2 MP paid):
    // Jump omitted, Walk 0 left, Run 1 left -> bestRemainingMp = 1 < 2 MP Hull Down -> Hull Down disabled!
    const lowCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 4,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const stoodSession = makeSession({
      turn: 1,
      events: [stoodEvent(1)],
    });

    const { rerender } = render(
      <MovementIntentComposer
        context={composerContext({
          capability: lowCap,
          session: stoodSession,
          hasJustStood: true,
        })}
      />,
    );

    const hullDownBtn = screen.getByTestId('posture-action-HULL_DOWN');
    expect(hullDownBtn).toBeDisabled();
    expect(hullDownBtn).toHaveAttribute(
      'aria-label',
      expect.stringContaining('only 1 MP remains'),
    );

    // runMP === 1 reduced stand cost (1 MP per GetUpStep.java:62) still allows empty Stationary Lock-In.
    const commitSpy = jest.fn();
    act(() => {
      useGameplayStore.setState({ commitComposedMovement: commitSpy });
    });
    const run1Cap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    rerender(
      <MovementIntentComposer
        context={composerContext({
          capability: run1Cap,
          session: stoodSession,
          hasJustStood: true,
        })}
      />,
    );

    expect(screen.getByTestId('ledger-row-paid-stand-up')).toHaveAttribute(
      'data-ledger-row-mp',
      '1',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 1 (0 left)',
    );
    const lockInBtn = screen.getByTestId('movement-lock-in-btn');
    expect(lockInBtn).toBeEnabled();
    fireEvent.click(lockInBtn);
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(commitSpy.mock.calls[0][1]).toBe(MovementType.Stationary);
  });
});
