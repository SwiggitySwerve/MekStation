/**
 * Movement mode label regression: the cost ledger, budget resolver, heat
 * preview and solo mode options all show the same full mode names, and the
 * heat preview falls back to "Move" for an unknown mode. Pins the output of
 * the shared label owner through every UI caller.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { MovementHeatPreview } from '../MovementHeatPreview';
import { BudgetResolver } from '../MovementIntentComposer/BudgetResolver';
import { CostLedger } from '../MovementIntentComposer/CostLedger';
import { movementModeOptions } from '../soloBattle/soloBattleBoard.model';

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
  it('covers every MovementType', () => {
    expect(FULL_NAMES.map(([mode]) => mode).sort()).toEqual(
      Object.values(MovementType).sort(),
    );
  });

  it.each(FULL_NAMES)('CostLedger names %s as %s', (mode, name) => {
    render(
      <CostLedger
        rows={[]}
        ledgerTotalMp={2}
        budgetOptions={[budget(mode)]}
        overEveryBudget={false}
        onRemoveRow={() => {}}
      />,
    );
    expect(screen.getByTestId(`ledger-budget-${mode}`)).toHaveTextContent(
      `${name} 5 (3 left)`,
    );
  });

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
      `${name} budget 5 MP; heat +1; enemy to-hit +1`,
    );
    expect(screen.getByTestId(`budget-option-${mode}`)).toHaveTextContent(name);
    expect(
      screen.getByRole('button', { name: `Lock in movement at ${name}` }),
    ).toBeInTheDocument();
  });

  it('BudgetResolver keeps Hold position for a stationary lock-in', () => {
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
        name: 'Hold position (lock in as Stationary)',
      }),
    ).toHaveTextContent('Hold position');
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

  it('solo mode options keep the Walk, Run, Jump names', () => {
    expect(
      movementModeOptions({ walkMP: 4, runMP: 6, jumpMP: 3 }).map(
        ({ type, label, mp }) => [type, label, mp],
      ),
    ).toEqual([
      [MovementType.Walk, 'Walk', 4],
      [MovementType.Run, 'Run', 6],
      [MovementType.Jump, 'Jump', 3],
    ]);
  });
});
