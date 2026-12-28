/**
 * Rejected Lock-In feedback. When the engine declines a composed order, the
 * store keeps the unlocked draft (`movementIntent` with `lockedMode: null`).
 * The composer must say so in the Lock In hint slot instead of silently
 * falling back to "Choose a budget", without engine detail or coordinates,
 * and must drop the notice on the next edit, mode pick, success or unit change.
 *
 * The store's `commitComposedMovement` is replaced with stand-ins that apply
 * the store's own accepted / rejected outcomes (see
 * `useGameplayStore.movementIntentRejectedCommit.test.ts` for the real path).
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IMovementIntentState } from '@/types/gameplay';

import { INITIAL_MOVEMENT_INTENT_STATE } from '@/lib/battle-session/planning/movementIntent';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  type IMovementCapability,
  type ITacticalCommandContext,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';
import { routePrices } from './routePrices.test-helpers';

const DECLINED =
  'Move declined. Your draft is kept. Adjust the route and try again.';

const capability: IMovementCapability = {
  walkMP: 2,
  runMP: 3,
  jumpMP: 0,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const proneUnit = {
  id: 'unit-a',
  position: { q: 3, r: -2 },
  facing: Facing.North,
  heat: 0,
  prone: true,
} as unknown as IUnitGameState;

const commandContext: ITacticalCommandContext = {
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

function context(
  overrides: Partial<IMovementComposerContext> = {},
): IMovementComposerContext {
  return {
    active: true,
    capability,
    unit: proneUnit,
    commandContext,
    startHex: { q: 3, r: -2 },
    startFacing: Facing.North,
    movementHeatProfile: 'mek',
    ...overrides,
  };
}

/** Mirrors the store's rejected branch: keep the draft, drop the lock. */
function rejectCommit(intent: IMovementIntentState): void {
  useGameplayStore.setState({
    plannedMovement: null,
    movementIntent: { ...intent, lockedMode: null },
  });
}

/** Mirrors the store's accepted branch: reset the composition. */
function acceptCommit(): void {
  useGameplayStore.setState({ movementIntent: INITIAL_MOVEMENT_INTENT_STATE });
}

function composeAndLockIn(): void {
  fireEvent.click(screen.getByTestId('posture-action-STAND_UP'));
  fireEvent.click(screen.getByTestId('budget-option-run'));
  fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
}

describe('MovementIntentComposer rejected Lock-In feedback', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('announces the declined move beside Lock In and keeps the draft', () => {
    useGameplayStore.setState({ commitComposedMovement: rejectCommit });
    render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();

    const feedback = screen.getByTestId('movement-lock-in-feedback');
    expect(feedback).toHaveTextContent(DECLINED);
    expect(feedback).toHaveAttribute('role', 'status');
    expect(
      screen.getByTestId('movement-lock-in-btn'),
    ).toHaveAccessibleDescription(DECLINED);
    // The feedback replaces the generic hint in the same slot.
    expect(
      screen.queryByTestId('movement-lock-in-hint'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/choose a budget/i)).not.toBeInTheDocument();
    // No coordinates or engine detail leak into the notice.
    expect(feedback.textContent).not.toMatch(/\d/);
    // The draft survives: its order is still chosen and priced.
    expect(screen.getByTestId('posture-action-STAND_UP')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(routePrices()).toMatchObject({ run: '2 of 3 MP' });
  });

  it('says nothing about a decline when the order is accepted', () => {
    useGameplayStore.setState({ commitComposedMovement: acceptCommit });
    render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();

    expect(
      screen.getByTestId('movement-lock-in-feedback'),
    ).toBeEmptyDOMElement();
    expect(screen.queryByText(DECLINED)).not.toBeInTheDocument();
  });

  it('says nothing when the commit never reached the engine (lock kept)', () => {
    useGameplayStore.setState({ commitComposedMovement: jest.fn() });
    render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();

    expect(screen.queryByText(DECLINED)).not.toBeInTheDocument();
  });

  it('clears the notice when the player picks a mode again', () => {
    useGameplayStore.setState({ commitComposedMovement: rejectCommit });
    render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();
    expect(screen.getByText(DECLINED)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('budget-option-run'));
    expect(screen.queryByText(DECLINED)).not.toBeInTheDocument();
  });

  it('clears the notice when the player edits the draft', () => {
    useGameplayStore.setState({ commitComposedMovement: rejectCommit });
    render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();
    expect(screen.getByText(DECLINED)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('posture-action-STAND_UP'));
    expect(screen.queryByText(DECLINED)).not.toBeInTheDocument();
  });

  it('clears the notice when another unit is shown', () => {
    useGameplayStore.setState({ commitComposedMovement: rejectCommit });
    const { rerender } = render(<MovementIntentComposer context={context()} />);
    composeAndLockIn();
    expect(screen.getByText(DECLINED)).toBeInTheDocument();

    const other = { ...proneUnit, id: 'unit-b' } as IUnitGameState;
    rerender(<MovementIntentComposer context={context({ unit: other })} />);
    expect(screen.queryByText(DECLINED)).not.toBeInTheDocument();
  });
});
