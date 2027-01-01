import React from 'react';

import type { Facing, IBudgetOption } from '@/types/gameplay';

import { FACING_LABELS } from '../FacingPicker.model';
import { useNamedBoard } from '../HexMapDisplay/BoardDirections';
import { shownFacing } from '../HexMapDisplay/projection';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { formatConsequenceLine, signed } from './movementConsequences';

/**
 * Lock In describes the selected mode even when the order panel is closed.
 * On the compact board this is part of the editable Orders button.
 */
export function LockInSummary({
  id,
  budget,
  placement,
  facing,
}: {
  readonly placement: 'board' | 'orders';
  readonly facing?: Facing | null;
  readonly id: string;
  readonly budget: IBudgetOption;
}): React.ReactElement {
  const board = useNamedBoard();
  const rolls = budget.checks?.length ?? 0;
  const price = `${MOVEMENT_TYPE_LABEL[budget.mode]} ${budget.ledgerMp} of ${budget.budgetMp} MP`;
  const rollCount = `${rolls} roll${rolls === 1 ? '' : 's'}`;
  return (
    <span
      id={id}
      data-testid="movement-lock-in-summary"
      data-summary-mode={budget.mode}
      data-summary-facing={facing ?? undefined}
      className="text-tactical-text-secondary flex min-w-0 shrink flex-col text-xs leading-4 tabular-nums"
    >
      {placement === 'board' ? (
        <>
          <span className="text-tactical-text-strong font-semibold">
            {price}
            {facing != null && (
              <span>
                {' '}
                ·{' '}
                <span className="sr-only @min-[365px]/battle:not-sr-only">
                  Facing{' '}
                </span>
                {FACING_LABELS[shownFacing(facing, board)]}
              </span>
            )}
          </span>
          <span>{formatConsequenceLine(budget, 'Fire', 'Def')}</span>
          {rolls > 0 && (
            <span className="text-tactical-warning font-semibold">
              {rollCount}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="text-tactical-text-strong font-semibold whitespace-nowrap">
            {price}
          </span>
          {(facing != null || budget.evasion !== undefined) && (
            <span className="whitespace-nowrap">
              <span className="sr-only">{' · '}</span>
              {facing != null && (
                <span>
                  <span className="sr-only @min-[365px]/battle:not-sr-only">
                    Facing{' '}
                  </span>
                  {FACING_LABELS[shownFacing(facing, board)]}
                </span>
              )}
              {facing != null && budget.evasion !== undefined && ' · '}
              {budget.evasion !== undefined && (
                <span>Def {signed(budget.evasion)}</span>
              )}
            </span>
          )}
          <span className="whitespace-nowrap">
            <span className="sr-only">{' · '}</span>
            {`Heat ${signed(budget.heatGenerated)}`}
            {rolls > 0 && (
              <span>
                {' · '}
                <span className="text-tactical-warning font-semibold">
                  {rollCount}
                </span>
              </span>
            )}
          </span>
        </>
      )}
    </span>
  );
}
