/**
 * The composer offers only the budgets Lock In accepts for the composed route,
 * checked on the live session's movement grid (WVR-6R jump-only repro: a
 * 5-hex jump over obstacles used to offer Walk 5 and Run 8 as well).
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { act, render, renderHook, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  ITacticalCommandContext,
  IUnitGameState,
} from '@/types/gameplay';

import { useGameMovementPlanning } from '@/components/gameplay/pages/gameSession/GameSessionPage.movement';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';

const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const unit: IUnitGameState = {
  id: 'wvr',
  side: GameSide.Player,
  position: { q: -1, r: 1 },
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

function obstacleGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 6 });
  const ring: readonly IHexCoordinate[] = [
    { q: -3, r: -3 },
    { q: -2, r: -3 },
    { q: -2, r: -2 },
    { q: -3, r: -1 },
    { q: -4, r: -1 },
    { q: -4, r: -2 },
  ];
  for (const coord of ring) {
    const hex = [...grid.hexes.values()].find(
      (candidate) =>
        candidate.coord.q === coord.q && candidate.coord.r === coord.r,
    );
    if (!hex) throw new Error(`missing hex ${coord.q},${coord.r}`);
    grid = setHex(grid, coord, hex.terrain, 3);
  }
  return grid;
}

const session: IGameSession = {
  id: 'route-budget-session',
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  config: {
    mapRadius: 6,
    turnLimit: 10,
    victoryConditions: ['elimination'],
    optionalRules: [],
  },
  units: [
    {
      id: unit.id,
      name: 'Wolverine',
      side: GameSide.Player,
      unitRef: 'wvr-6r',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
    },
  ],
  events: [],
  currentState: {
    gameId: 'route-budget-session',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    initiativeWinner: GameSide.Player,
    firstMover: GameSide.Player,
    activationIndex: 0,
    units: { [unit.id]: unit },
    turnEvents: [],
  },
};

const commandContext: ITacticalCommandContext = {
  activeUnitId: unit.id,
  selectedUnitId: unit.id,
  targetUnitId: null,
  hoveredHex: null,
  phase: GamePhase.Movement,
  canAct: true,
  activeUnitProne: false,
  activeUnitHullDown: false,
  activeUnitHeat: 0,
  movementCapability: wolverine,
};

const context: IMovementComposerContext = {
  active: true,
  capability: wolverine,
  unit,
  commandContext,
  startHex: unit.position,
  startFacing: unit.facing,
  movementHeatProfile: 'mek',
  session,
};

describe('MovementIntentComposer route-checked budgets', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('offers only Jump for a jump-only route on the live grid', () => {
    const grid = obstacleGrid();
    // Use the page's actual movement hook. The component has no private
    // session or grid to consult, so the map's verdict must reach the dock.
    const live = {
      getGrid: () => grid,
      getMovementCapability: () => wolverine,
      getSession: () => session,
      isGameOver: () => false,
    } as unknown as InteractiveSession;
    const { result } = renderHook(() =>
      useGameMovementPlanning({
        session,
        interactiveSession: live,
        phase: GamePhase.Movement,
        selectedUnitId: unit.id,
        handleInteractiveHexClick: jest.fn(),
      }),
    );
    expect(result.current.composerActive).toBe(true);
    act(() => result.current.handleHexClick({ q: -3, r: -2 }));
    expect(result.current.composedLegs).toHaveLength(1);
    const budgetOptions = result.current.budgetOptions;
    expect(
      budgetOptions?.filter((b) => b.affordable).map((b) => b.mode),
    ).toEqual([MovementType.Jump]);
    render(<MovementIntentComposer context={{ ...context, budgetOptions }} />);

    expect(screen.getByTestId('budget-option-jump')).toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-walk')).not.toBeInTheDocument();
    expect(screen.queryByTestId('budget-option-run')).not.toBeInTheDocument();
    expect(screen.getByTestId('budget-forced-badge-jump')).toBeInTheDocument();
    for (const mode of ['walk', 'run']) {
      const chip = screen.getByTestId('ledger-budget-' + mode);
      expect(chip).toHaveAttribute('data-budget-affordability', 'blocked');
      expect(chip).toHaveTextContent('route blocked');
      expect(chip).not.toHaveTextContent('left');
    }
    expect(screen.getByTestId('ledger-budget-jump')).toHaveTextContent(
      '0 left',
    );
  });
});
