/**
 * Movement mode label regression: the budget resolver and
 * the heat preview show the same full mode names, and the
 * heat preview falls back to "Move" for an unknown mode. Pins the output of
 * the shared label owner through every UI caller.
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { MovementHeatPreview } from '../MovementHeatPreview';
import { BudgetResolver } from '../MovementIntentComposer/BudgetResolver';

const FULL_NAMES: ReadonlyArray<readonly [MovementType, string]> = [
  [MovementType.Stationary, 'Stationary'],
  [MovementType.Walk, 'Walk'],
  [MovementType.Run, 'Run'],
  [MovementType.Sprint, 'Sprint'],
  [MovementType.Evade, 'Evade'],
  [MovementType.Jump, 'Jump'],
];

function budget(mode: MovementType): IBudgetOption {
  return {
    mode,
    budgetMp: 5,
    ledgerMp: 2,
    affordable: true,
    heatGenerated: 1,
    attackerToHitModifier: 1,
  };
}

describe('movement mode labels', () => {
  it.each(FULL_NAMES)('BudgetResolver names %s as %s', (mode, name) => {
    render(
      <BudgetResolver
        affordableBudgets={[
          budget(mode),
          budget(
            mode === MovementType.Walk ? MovementType.Run : MovementType.Walk,
          ),
        ]}
        pendingMode={mode}
        lockBlocked={false}
        onPickMode={() => {}}
        onLockIn={() => {}}
      />,
    );
    expect(screen.getByTestId(`budget-option-${mode}`)).toHaveAccessibleName(
      `${name} budget 5 MP; heat +1; ${mode === MovementType.Sprint ? 'no attacks' : 'your fire +1'}`,
    );
    expect(screen.getByTestId(`budget-option-${mode}`)).toHaveTextContent(name);
    expect(
      screen.getByRole('button', { name: `Lock in movement at ${name}` }),
    ).toBeInTheDocument();
  });

  it('BudgetResolver keeps Hold Position for a stationary lock-in', () => {
    render(
      <BudgetResolver
        affordableBudgets={[]}
        pendingMode={null}
        lockBlocked={false}
        stationaryLockIn
        onPickMode={() => {}}
        onLockIn={() => {}}
      />,
    );
    expect(
      screen.getByRole('button', {
        name: 'Hold Position (lock in as Stationary)',
      }),
    ).toHaveTextContent('Hold Position');
  });

  it.each(FULL_NAMES)('MovementHeatPreview names %s as %s', (mode, name) => {
    render(<MovementHeatPreview movementType={mode} heatGenerated={0} />);
    expect(screen.getByTestId('movement-heat-preview')).toHaveTextContent(
      `(${name})`,
    );
  });

  it('MovementHeatPreview falls back to Move for an unknown mode', () => {
    render(
      <MovementHeatPreview
        movementType={'hover' as MovementType}
        heatGenerated={0}
      />,
    );
    expect(screen.getByTestId('movement-heat-preview')).toHaveTextContent(
      '(Move)',
    );
  });
});
