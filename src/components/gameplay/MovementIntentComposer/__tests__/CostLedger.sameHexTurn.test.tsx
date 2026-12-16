/**
 * A drafted same-hex turn shows as one removable "Turn in Place" row carrying
 * its turning MP, never as an empty Move row.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IMovementIntentState } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';

import { buildCostLedgerRows, CostLedger } from '../CostLedger';

const drafted: IMovementIntentState = {
  items: [
    { kind: 'posture', action: 'STAND_UP', mpCost: 2 },
    {
      kind: 'locomotion',
      legs: [],
      finalFacing: Facing.South,
      finalFacingMpCost: 0,
    },
  ],
  lockedMode: null,
};

describe('CostLedger same-hex turn', () => {
  it('lists the turn as a removable Turn in Place row, even when free after standing', () => {
    expect(buildCostLedgerRows(drafted)).toEqual([
      {
        index: 0,
        label: 'Stand Up',
        mpCost: 2,
        removable: true,
        kind: 'posture',
      },
      {
        index: 1,
        id: 'turn-in-place',
        label: 'Turn in Place',
        mpCost: 0,
        removable: true,
        kind: 'facing',
      },
    ]);
  });

  it('removes the turn by its item index', () => {
    const onRemoveRow = jest.fn();
    render(
      <CostLedger
        rows={buildCostLedgerRows(drafted)}
        ledgerTotalMp={2}
        budgetOptions={[]}
        overEveryBudget={false}
        onRemoveRow={onRemoveRow}
      />,
    );
    expect(screen.getByTestId('ledger-row-turn-in-place')).toHaveTextContent(
      'Turn in Place',
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Turn in Place' }),
    );
    expect(onRemoveRow).toHaveBeenCalledWith(1);
  });
});
