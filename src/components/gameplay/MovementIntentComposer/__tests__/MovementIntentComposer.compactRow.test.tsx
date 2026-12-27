/**
 * MovementIntentComposer compact dock row (phase 6 tactical-move delivery).
 *
 * jsdom cannot measure pixels, so these tests pin the structural contracts
 * that keep the composer a compact desktop row inside the TacticalActionDock:
 *
 *  - the root lays out as a responsive grid that stacks on narrow screens and
 *    becomes one aligned row on desktop;
 *  - the posture list and ledger rows are bounded scroll regions, so many path
 *    rows or postures cannot push the resolver or the board offscreen, and the
 *    bounded regions stay keyboard reachable;
 *  - the root names the next choice (plot, mode, Lock In, recompose);
 *  - Lock In is described by its enablement hint, and a disabled posture keeps
 *    its real reason reachable by pointer (title) and assistive tech.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import {
  Facing,
  GamePhase,
  GameSide,
  type IMovementCapability,
  type ITacticalCommandContext,
} from '@/types/gameplay';

import type { IPosturePaletteEntry } from '../composer.types';
import type { IMovementComposerContext } from '../composer.types';

import { CostLedger } from '../CostLedger';
import { MovementIntentComposer } from '../MovementIntentComposer';
import { PosturePalette } from '../PosturePalette';

const capability: IMovementCapability = {
  walkMP: 2,
  runMP: 3,
  jumpMP: 0,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const proneUnit = createTacticalMapUnitState({
  id: 'unit-a',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  prone: true,
});

function commandContext(): ITacticalCommandContext {
  return {
    activeUnitId: 'unit-a',
    selectedUnitId: 'unit-a',
    targetUnitId: null,
    hoveredHex: null,
    phase: GamePhase.Movement,
    canAct: true,
    activeUnitProne: true,
    activeUnitHullDown: false,
    activeUnitHeat: 0,
    movementCapability: capability,
  };
}

function context(): IMovementComposerContext {
  return {
    active: true,
    capability,
    unit: proneUnit,
    commandContext: commandContext(),
    movementHeatProfile: 'mek',
  };
}

describe('MovementIntentComposer compact dock row', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('lays out as a responsive grid that becomes one desktop row', () => {
    render(<MovementIntentComposer context={context()} />);
    const root = screen.getByTestId('movement-intent-composer');
    expect(root).toHaveAttribute('data-composer-layout', 'compact-row');
    expect(root.className).toMatch(/(^|\s)grid(\s|$)/);
    expect(root.className).toMatch(/lg:grid-cols-/);
    expect(root.className).not.toMatch(/flex-wrap/);
  });

  it('names the next choice as the composition advances', () => {
    render(<MovementIntentComposer context={context()} />);
    const root = screen.getByTestId('movement-intent-composer');
    expect(root).toHaveAttribute('data-composer-next-step', 'plot-or-stay');

    fireEvent.click(screen.getByTestId('posture-action-STAND_UP'));
    expect(root).toHaveAttribute('data-composer-next-step', 'choose-mode');

    fireEvent.click(screen.getByTestId('budget-option-run'));
    expect(root).toHaveAttribute('data-composer-next-step', 'lock-in');
  });

  it('describes Lock In with its enablement hint', () => {
    render(<MovementIntentComposer context={context()} />);
    fireEvent.click(screen.getByTestId('posture-action-STAND_UP'));
    const lockIn = screen.getByTestId('movement-lock-in-btn');
    const hint = screen.getByTestId('movement-lock-in-hint');
    expect(hint.id).not.toBe('');
    expect(lockIn.getAttribute('aria-describedby')).toContain(hint.id);
    expect(lockIn).toHaveAccessibleDescription(/choose a budget/i);
  });

  it('outlines Hold Position and fills Lock In once a mode is chosen', () => {
    render(<MovementIntentComposer context={context()} />);
    const lockIn = screen.getByTestId('movement-lock-in-btn');
    // Stationary lock-in is actionable with nothing composed, but it is one
    // choice among others and not the expected next step.
    expect(lockIn).toBeEnabled();
    expect(lockIn).toHaveTextContent('Hold Position');
    expect(lockIn).toHaveAttribute('data-lock-tone', 'secondary');
    expect(lockIn).not.toHaveClass('bg-tactical-primary');

    fireEvent.click(screen.getByTestId('posture-action-STAND_UP'));
    expect(lockIn).toBeDisabled();
    expect(lockIn).toHaveTextContent('Lock In');
    expect(lockIn).toHaveAttribute('data-lock-tone', 'disabled');

    fireEvent.click(screen.getByTestId('budget-option-run'));
    expect(lockIn).toHaveAttribute('data-lock-tone', 'primary');
    expect(lockIn).toHaveClass('bg-tactical-primary');
  });
});

describe('bounded composer regions', () => {
  it('keeps many ledger rows in a bounded, keyboard-reachable scroll region', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      index,
      label: `Evade ${index}`,
      mpCost: 1,
      removable: true,
    }));
    render(
      <CostLedger
        rows={rows}
        ledgerTotalMp={12}
        budgetOptions={[]}
        overEveryBudget={false}
        onRemoveRow={jest.fn()}
      />,
    );
    const region = screen.getByTestId('movement-cost-ledger-rows');
    expect(region.className).toMatch(/overflow-y-auto/);
    expect(region.className).toMatch(/max-h-/);
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveAccessibleName(/ledger items/i);
    expect(region.querySelectorAll('[role="row"]')).toHaveLength(12);
    // Totals stay outside the scroll region so they never scroll away.
    expect(region).not.toContainElement(
      screen.getByTestId('movement-cost-ledger-total'),
    );
  });

  it('keeps the posture list bounded and the disabled reason reachable', () => {
    const entries: IPosturePaletteEntry[] = [
      {
        action: 'STAND_UP',
        label: 'Stand Up',
        hotkey: 'S',
        mpCost: 2,
        disabled: false,
      },
      {
        action: 'HULL_DOWN',
        label: 'Hull Down',
        hotkey: 'H',
        mpCost: 4,
        disabled: true,
        disabledReason: 'Needs 4 MP; only 1 MP remains',
      },
    ];
    render(<PosturePalette entries={entries} onAddPosture={jest.fn()} />);
    const list = screen.getByTestId('movement-posture-palette-list');
    expect(list.className).toMatch(/overflow-y-auto/);
    expect(list.className).toMatch(/max-h-/);
    const hullDown = screen.getByTestId('posture-action-HULL_DOWN');
    expect(hullDown).toHaveAttribute('title', 'Needs 4 MP; only 1 MP remains');
    expect(hullDown).toHaveAccessibleDescription(
      'Needs 4 MP; only 1 MP remains',
    );
  });
});
