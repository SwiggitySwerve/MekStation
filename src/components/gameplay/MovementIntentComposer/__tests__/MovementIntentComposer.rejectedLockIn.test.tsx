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

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
} from '@/lib/battle-session/planning/movementIntent';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import {
  Facing,
  GamePhase,
  GameSide,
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

const proneUnit = createTacticalMapUnitState({
  id: 'unit-a',
  side: GameSide.Player,
  position: { q: 3, r: -2 },
  facing: Facing.North,
  prone: true,
});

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

describe('MovementIntentComposer drafted order that cannot go with a route', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });

  it('says why a Careful Stand with a route cannot be locked in', () => {
    const route = appendWaypointReducer(
      addPostureActionReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        'CAREFUL_STAND',
        2,
      ),
      {
        from: { hex: proneUnit.position, facingChange: 0 },
        to: { hex: { q: 3, r: -3 }, facingChange: 0 },
        path: [{ q: 3, r: -3 }],
        mpCost: 1,
      },
      Facing.North,
    );
    useGameplayStore.setState({ movementIntent: route });
    render(<MovementIntentComposer context={context({ budgetOptions: [] })} />);

    expect(screen.getByTestId('movement-lock-in-hint')).toHaveTextContent(
      'Careful stand consumes the movement for this turn. Remove the route or the order.',
    );
  });

  it('says why going prone cannot be locked in with a route', () => {
    const route = appendWaypointReducer(
      addPostureActionReducer(INITIAL_MOVEMENT_INTENT_STATE, 'GO_PRONE', 0),
      {
        from: { hex: proneUnit.position, facingChange: 0 },
        to: { hex: { q: 3, r: -3 }, facingChange: 0 },
        path: [{ q: 3, r: -3 }],
        mpCost: 1,
      },
      Facing.North,
    );
    useGameplayStore.setState({ movementIntent: route });
    render(
      <MovementIntentComposer
        context={context({
          budgetOptions: [],
          unit: { ...proneUnit, prone: false, hullDown: true },
        })}
      />,
    );

    expect(screen.getByTestId('movement-lock-in-hint')).toHaveTextContent(
      'A hull-down unit goes prone in its own hex. Remove the route or the order.',
    );
  });

  it('keeps drafted postures interactive instead of falsely disabling them when budgets empty', () => {
    const refused = appendWaypointReducer(
      addPostureActionReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        'CAREFUL_STAND',
        2,
      ),
      {
        from: { hex: proneUnit.position, facingChange: 0 },
        to: { hex: { q: 3, r: -3 }, facingChange: 0 },
        path: [{ q: 3, r: -3 }],
        mpCost: 1,
      },
      Facing.North,
    );
    useGameplayStore.setState({ movementIntent: refused });
    render(<MovementIntentComposer context={context({ budgetOptions: [] })} />);

    const careful = screen.getByTestId('posture-action-CAREFUL_STAND');
    expect(careful).toBeEnabled();
    expect(careful).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(careful);
    expect(
      useGameplayStore
        .getState()
        .movementIntent.items.some(
          (item) => item.kind === 'posture' && item.action === 'CAREFUL_STAND',
        ),
    ).toBe(false);
  });
});
