/**
 * CostLedger tests (task 4.3). Proves per-item rows, running total, per-budget
 * affordability columns (affordable / affordable-exhausted / over), the
 * world-change recompute flag, and the row-remove dispatch. Covers the spec
 * scenario "Ledger totals against damaged budgets".
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption, IMovementIntentState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { buildCostLedgerRows, CostLedger } from '../CostLedger';
import { expectCoarseTouchTarget } from './touchTarget.test-helpers';

function budget(
  mode: MovementType,
  budgetMp: number,
  affordable: boolean,
  ledgerMp: number,
): IBudgetOption {
  return {
    mode,
    budgetMp,
    ledgerMp,
    affordable,
    heatGenerated: mode === MovementType.Run ? 2 : 1,
    attackerToHitModifier: mode === MovementType.Run ? 2 : 1,
  };
}

describe('buildCostLedgerRows', () => {
  it('emits a removable row per posture and one summary row for locomotion', () => {
    const intent: IMovementIntentState = {
      items: [
        { kind: 'posture', action: 'CAREFUL_STAND', mpCost: 2 },
        {
          kind: 'locomotion',
          legs: [
            {
              from: { hex: { q: 0, r: 0 }, facingChange: 0 },
              to: { hex: { q: 1, r: 0 }, facingChange: 0 },
              path: [{ q: 1, r: 0 }],
              mpCost: 3,
            },
          ],
          finalFacing: 0,
        },
      ],
      lockedMode: null,
    };
    const rows = buildCostLedgerRows(intent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      label: 'Careful Stand',
      mpCost: 2,
      removable: true,
    });
    expect(rows[1]).toMatchObject({ mpCost: 3, removable: false });
  });

  it('adds a row for the turn to a final facing past the path end', () => {
    const intent: IMovementIntentState = {
      items: [
        {
          kind: 'locomotion',
          legs: [
            {
              from: { hex: { q: 0, r: 0 }, facingChange: 0 },
              to: { hex: { q: 0, r: -1 }, facingChange: 0 },
              path: [{ q: 0, r: -1 }],
              mpCost: 1,
            },
          ],
          finalFacing: 1,
          finalFacingMpCost: 1,
        },
      ],
      lockedMode: null,
    };
    const rows = buildCostLedgerRows(intent);

    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      id: 'final-facing',
      label: 'Turn to Facing (Walk/Run)',
      mpCost: 1,
      removable: false,
    });
  });
});

describe('CostLedger', () => {
  it('marks Walk affordable-exhausted (0 left) and Run affordable (1 left) at total 2 MP', () => {
    // Spec scenario: engine-crit unit Walk 2 / Run 3, Careful Stand 2 MP.
    render(
      <CostLedger
        rows={[
          { index: 0, label: 'Careful Stand', mpCost: 2, removable: true },
        ]}
        ledgerTotalMp={2}
        budgetOptions={[
          budget(MovementType.Walk, 2, true, 2),
          budget(MovementType.Run, 3, true, 2),
        ]}
        overEveryBudget={false}
        onRemoveRow={() => {}}
      />,
    );
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '2 MP',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveAttribute(
      'data-budget-affordability',
      'exhausted',
    );
    expect(screen.getByTestId('ledger-budget-run')).toHaveAttribute(
      'data-budget-affordability',
      'affordable',
    );
  });

  it('flags the recompute state and marks a budget over when the total exceeds it', () => {
    render(
      <CostLedger
        rows={[
          { index: 0, label: 'Careful Stand', mpCost: 4, removable: true },
        ]}
        ledgerTotalMp={4}
        budgetOptions={[budget(MovementType.Walk, 2, false, 4)]}
        overEveryBudget
        onRemoveRow={() => {}}
      />,
    );
    expect(
      screen.getByTestId('movement-cost-ledger-recompute-flag'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ledger-budget-walk')).toHaveAttribute(
      'data-budget-affordability',
      'over',
    );
  });

  it("marks each budget against its own ledger total: a facing turn leaves Jump's chip alone", () => {
    render(
      <CostLedger
        rows={[
          { index: 0, label: 'Move (1 leg)', mpCost: 3, removable: false },
          {
            index: 0,
            id: 'final-facing',
            label: 'Turn to Facing (Walk/Run)',
            mpCost: 2,
            removable: false,
          },
        ]}
        ledgerTotalMp={5}
        budgetOptions={[
          budget(MovementType.Run, 3, false, 5),
          budget(MovementType.Jump, 3, true, 3),
        ]}
        overEveryBudget={false}
        onRemoveRow={() => {}}
      />,
    );
    expect(screen.getByTestId('ledger-budget-run')).toHaveTextContent(
      'Run 3 (over by 2)',
    );
    expect(screen.getByTestId('ledger-budget-jump')).toHaveAttribute(
      'data-budget-affordability',
      'exhausted',
    );
  });

  it('dispatches onRemoveRow with the row index for removable rows', () => {
    const onRemoveRow = jest.fn();
    render(
      <CostLedger
        rows={[{ index: 1, label: 'Stand Up', mpCost: 2, removable: true }]}
        ledgerTotalMp={2}
        budgetOptions={[budget(MovementType.Walk, 4, true, 2)]}
        overEveryBudget={false}
        onRemoveRow={onRemoveRow}
      />,
    );
    fireEvent.click(screen.getByTestId('ledger-row-remove-1'));
    expect(onRemoveRow).toHaveBeenCalledWith(1);
  });

  it('keeps the row remove control at 44px square for coarse pointers', () => {
    render(
      <CostLedger
        rows={[{ index: 1, label: 'Stand Up', mpCost: 2, removable: true }]}
        ledgerTotalMp={2}
        budgetOptions={[budget(MovementType.Walk, 4, true, 2)]}
        overEveryBudget={false}
        onRemoveRow={() => {}}
      />,
    );
    expectCoarseTouchTarget(screen.getByTestId('ledger-row-remove-1'), {
      width: true,
    });
  });
});
