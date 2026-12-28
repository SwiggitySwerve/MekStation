/**
 * What the composer asks for next: the root names the next choice (plot, mode,
 * Lock In, recompose), Lock In is described by its enablement hint, and a
 * disabled posture keeps its real reason reachable by pointer (title) and
 * assistive tech.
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

describe('MovementIntentComposer next choice', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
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

describe('disabled posture', () => {
  it('keeps its reason reachable', () => {
    const entries: IPosturePaletteEntry[] = [
      {
        action: 'STAND_UP',
        label: 'Stand Up',
        mpCost: 2,
        disabled: false,
      },
      {
        action: 'HULL_DOWN',
        label: 'Hull Down',
        mpCost: 4,
        disabled: true,
        disabledReason: 'Needs 4 MP; only 1 MP remains',
      },
    ];
    render(<PosturePalette entries={entries} onAddPosture={jest.fn()} />);
    const hullDown = screen.getByTestId('posture-action-HULL_DOWN');
    expect(hullDown).toHaveAttribute(
      'title',
      'Hull Down · Needs 4 MP; only 1 MP remains',
    );
    expect(hullDown).toHaveAccessibleDescription(
      'Needs 4 MP; only 1 MP remains',
    );
  });
});
