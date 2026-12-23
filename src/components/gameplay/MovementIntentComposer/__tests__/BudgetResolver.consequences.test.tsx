/**
 * BudgetResolver movement-consequence tests: each mode shows its defensive
 * evasion, heat and own-attack cost before Lock In, and any piloting roll the
 * route needs is called out per mode (reason, hex, target number when known)
 * before a mode is picked. Values come straight from `IBudgetOption`; the
 * resolver formats them and derives nothing.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType, PSRTrigger } from '@/types/gameplay';

import { BudgetResolver } from '../BudgetResolver';

type IForecast = NonNullable<IBudgetOption['checks']>[number];

function budget(
  mode: MovementType,
  extra: Partial<IBudgetOption> = {},
): IBudgetOption {
  return {
    mode,
    budgetMp: 6,
    ledgerMp: 4,
    affordable: true,
    heatGenerated: mode === MovementType.Run ? 2 : 1,
    attackerToHitModifier: mode === MovementType.Run ? 2 : 1,
    ...extra,
  };
}

const skid: IForecast = {
  reason: 'Running on pavement while turning',
  reasonCode: 'skid',
  hex: { q: 3, r: -1 },
  step: 4,
  targetNumber: 7,
  additionalModifier: 1,
};

function renderResolver(
  budgets: readonly IBudgetOption[],
  pendingMode: MovementType | null = null,
): void {
  render(
    <BudgetResolver
      affordableBudgets={budgets}
      pendingMode={pendingMode}
      lockBlocked={false}
      onPickMode={() => {}}
      onLockIn={() => {}}
    />,
  );
}

describe('BudgetResolver movement consequences', () => {
  it('shows evasion, heat and own-attack cost per mode without changing the option name', () => {
    renderResolver([
      budget(MovementType.Walk, { evasion: 1 }),
      budget(MovementType.Run, { evasion: 2 }),
    ]);
    const run = screen.getByTestId('budget-consequences-run');
    expect(screen.getByTestId('budget-option-run')).toHaveTextContent(
      '4 of 6 MP',
    );
    expect(run).toHaveTextContent('Heat +2');
    expect(run).toHaveTextContent('Defense +2');
    expect(run).toHaveTextContent('Your fire +2');
    expect(screen.getByTestId('budget-option-run')).toHaveAttribute(
      'data-budget-evasion',
      '2',
    );
    expect(screen.getByTestId('budget-option-run')).toHaveAccessibleName(
      'Run budget 6 MP; heat +2; your fire +2',
    );
    expect(screen.getByTestId('budget-option-run')).toHaveAccessibleDescription(
      'Route uses 4 of 6 MP. Enemies need +2 to hit this unit. This unit’s attacks take +2.',
    );
  });

  it('omits the defense figure when the forecast has no evasion value', () => {
    renderResolver([budget(MovementType.Walk)]);
    const walk = screen.getByTestId('budget-consequences-walk');
    expect(walk).toHaveTextContent('Heat +1');
    expect(walk).not.toHaveTextContent('Defense');
    expect(screen.getByTestId('budget-option-walk')).not.toHaveAttribute(
      'data-budget-evasion',
    );
  });

  it('warns about a piloting roll for the mode that needs it before any mode is picked', () => {
    renderResolver([
      budget(MovementType.Walk, { evasion: 1, checks: [] }),
      budget(MovementType.Run, { evasion: 2, checks: [skid] }),
    ]);
    expect(screen.queryByTestId('budget-checks-walk')).not.toBeInTheDocument();
    expect(screen.getByTestId('budget-roll-badge-run')).toHaveTextContent(
      'Roll',
    );
    const warnings = screen.getByTestId('budget-checks-run');
    const item = within(warnings).getByTestId('budget-check-run-0');
    expect(item).toHaveTextContent(
      'Run: piloting roll at hex 3,-1 (TN 7) — Running on pavement while turning',
    );
    expect(item).toHaveAttribute('data-check-reason-code', 'skid');
    expect(item).toHaveAttribute('data-check-step', '4');
    expect(screen.getByTestId('budget-option-run')).toHaveAccessibleDescription(
      'Route uses 4 of 6 MP. Enemies need +2 to hit this unit. This unit’s attacks take +2. Run: piloting roll at hex 3,-1 (TN 7) — Running on pavement while turning',
    );
  });

  it('warns of a MASC check before the run that needs it', () => {
    renderResolver([
      budget(MovementType.Run, {
        checks: [
          {
            reason: 'MASC failure',
            reasonCode: PSRTrigger.MASCFailure,
            hex: { q: 0, r: 0 },
            step: 0,
            targetNumber: 3,
            additionalModifier: 0,
          },
        ],
      }),
    ]);
    expect(screen.getByTestId('budget-check-run-0')).toHaveTextContent(
      'Run: MASC check before moving (TN 3)',
    );
  });

  it('shows the roll modifier when the target number is not yet known', () => {
    renderResolver([
      budget(MovementType.Jump, {
        checks: [
          {
            reason: 'Landing in rubble',
            hex: { q: 0, r: 2 },
            step: 2,
            additionalModifier: 1,
          },
          {
            reason: 'Entering deep water',
            hex: { q: 1, r: 2 },
            step: 3,
            additionalModifier: 0,
          },
        ],
      }),
    ]);
    expect(screen.getByTestId('budget-check-jump-0')).toHaveTextContent(
      'Jump: piloting roll at hex 0,2 (+1) — Landing in rubble',
    );
    expect(screen.getByTestId('budget-check-jump-1')).toHaveTextContent(
      'Jump: piloting roll at hex 1,2 — Entering deep water',
    );
  });

  it('keeps warnings outside the option button so the control stays one tap target', () => {
    renderResolver([budget(MovementType.Run, { checks: [skid] })]);
    const option = screen.getByTestId('budget-option-run');
    expect(
      within(option).queryByTestId('budget-checks-run'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('budget-checks-run').tagName).toBe('UL');
  });
});
