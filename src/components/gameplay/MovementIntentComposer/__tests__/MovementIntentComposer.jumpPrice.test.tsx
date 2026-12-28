/**
 * Each speed shows what the draft costs at that speed. Desktop live play: a
 * Walk-routed -3,-2 → -2,-4 leg via -2,-3 ending facing Northeast costs 4
 * ground MP + 1 turn, while a jump costs 2 MP (hex distance; jumps turn free).
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';
import { routePrices } from './routePrices.test-helpers';

const capability: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const unit = {
  id: 'wvr',
  position: { q: -3, r: -2 },
  facing: Facing.North,
  heat: 0,
  prone: false,
  hullDown: false,
} as unknown as IUnitGameState;

function context(
  mover: IMovementCapability = capability,
  hullDown = false,
): IMovementComposerContext {
  return {
    active: true,
    capability: mover,
    unit: { ...unit, hullDown },
    commandContext: {
      activeUnitId: unit.id,
      selectedUnitId: unit.id,
      targetUnitId: null,
      hoveredHex: null,
      phase: GamePhase.Movement,
      canAct: true,
      activeUnitProne: false,
      activeUnitHullDown: hullDown,
      activeUnitHeat: 0,
      movementCapability: mover,
    },
    startHex: unit.position,
    startFacing: unit.facing,
    movementHeatProfile: 'mek',
  };
}

function composeLeg(): void {
  useGameplayStore.setState({
    movementIntent: {
      items: [
        {
          kind: 'locomotion',
          legs: [
            {
              from: { hex: { q: -3, r: -2 }, facingChange: 0 },
              to: { hex: { q: -2, r: -4 }, facingChange: 0 },
              path: [
                { q: -2, r: -3 },
                { q: -2, r: -4 },
              ],
              mpCost: 4,
            },
          ],
          finalFacing: Facing.Northeast,
          finalFacingMpCost: 1,
        },
      ],
      lockedMode: null,
    },
  });
}

// Ground: 4 leg MP + 1 final turn. Jump: 2 MP, turn free.
const PRICES = { walk: '5 of 5 MP', run: '5 of 8 MP', jump: '2 of 5 MP' };

describe('MovementIntentComposer prices the draft at every speed', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    composeLeg();
  });

  it('prices the ground speeds with the turn and the jump without it, whichever is picked', () => {
    const commit = jest.fn();
    useGameplayStore.setState({ commitComposedMovement: commit });
    render(<MovementIntentComposer context={context()} />);
    expect(routePrices()).toEqual(PRICES);

    for (const mode of ['jump', 'walk', 'run']) {
      fireEvent.click(screen.getByTestId(`budget-option-${mode}`));
      expect(routePrices()).toEqual(PRICES);
    }
    // Picking never commits.
    expect(commit).not.toHaveBeenCalled();
    expect(useGameplayStore.getState().movementIntent.lockedMode).toBeNull();
  });

  it('prices a forced Jump as Jump without an explicit pick', () => {
    render(
      <MovementIntentComposer
        context={context({ ...capability, walkMP: 3, runMP: 4 })}
      />,
    );
    expect(screen.getByTestId('budget-forced-badge-jump')).toBeInTheDocument();
    expect(routePrices()).toEqual({ jump: '2 of 5 MP' });
    expect(screen.getByTestId('movement-lock-in-btn')).toBeDisabled();
  });

  // A hull-down unit must stand before it jumps (`standaloneStandUp.ts`).
  it('adds the exit from hull down to the ground speeds and offers no jump', () => {
    render(
      <MovementIntentComposer
        context={context({ ...capability, walkMP: 8, runMP: 12 }, true)}
      />,
    );
    expect(routePrices()).toEqual({
      walk: '7 of 8 MP',
      run: '7 of 12 MP',
    });
  });
});
