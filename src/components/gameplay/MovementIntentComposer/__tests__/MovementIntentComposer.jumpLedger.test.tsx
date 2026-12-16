/**
 * The cost ledger prices the budget the player is composing for. Desktop live
 * play: a Walk-routed -3,-2 → -2,-4 leg via -2,-3 ending facing Northeast
 * costs 4 ground MP + 1 turn, while Lock In for Jump charges 2 MP (hex
 * distance; jumps turn free). The ledger used to show the ground rows and
 * total even with Jump chosen.
 *
 * Budget options are controlled here with the ledger totals the pricing owner
 * (`selectLedgerTotalMpForMode` / `IBudgetOption.ledgerMp`) reports.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  MovementType,
  type IBudgetOption,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IMovementComposerContext } from '../composer.types';

import { MovementIntentComposer } from '../MovementIntentComposer';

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

function budget(
  mode: MovementType,
  budgetMp: number,
  ledgerMp: number,
): IBudgetOption {
  return {
    mode,
    budgetMp,
    ledgerMp,
    affordable: ledgerMp <= budgetMp,
    heatGenerated: mode === MovementType.Jump ? 3 : 1,
    attackerToHitModifier: 1,
  };
}

// Ground: 4 leg MP + 1 final turn. Jump: 2 MP, turn free.
const allBudgets: readonly IBudgetOption[] = [
  budget(MovementType.Walk, 5, 5),
  budget(MovementType.Run, 8, 5),
  budget(MovementType.Jump, 5, 2),
];

function context(
  budgetOptions: readonly IBudgetOption[] = allBudgets,
): IMovementComposerContext {
  return {
    active: true,
    capability,
    unit,
    commandContext: {
      activeUnitId: unit.id,
      selectedUnitId: unit.id,
      targetUnitId: null,
      hoveredHex: null,
      phase: GamePhase.Movement,
      canAct: true,
      activeUnitProne: false,
      activeUnitHullDown: false,
      activeUnitHeat: 0,
      movementCapability: capability,
    },
    startHex: unit.position,
    startFacing: unit.facing,
    movementHeatProfile: 'mek',
    budgetOptions,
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

function expectGroundLedger(): void {
  expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
    /^Total5 MP$/,
  );
  expect(screen.getByTestId('ledger-row-0')).toHaveAttribute(
    'data-ledger-row-mp',
    '4',
  );
  const facing = screen.getByTestId('ledger-row-final-facing');
  expect(facing).toHaveAttribute('data-ledger-row-mp', '1');
  expect(facing).toHaveTextContent('Turn to Facing (Walk/Run)');
}

function expectJumpLedger(): void {
  const total = screen.getByTestId('movement-cost-ledger-total');
  expect(total).toHaveTextContent('Jump total');
  expect(total).toHaveTextContent('2 MP');
  expect(screen.getByTestId('movement-cost-ledger')).toHaveAttribute(
    'data-ledger-total',
    '2',
  );
  expect(screen.getByTestId('ledger-row-0')).toHaveAttribute(
    'data-ledger-row-mp',
    '2',
  );
  const facing = screen.getByTestId('ledger-row-final-facing');
  expect(facing).toHaveAttribute('data-ledger-row-mp', '0');
  expect(facing).toHaveTextContent(/free on Jump/i);
}

describe('MovementIntentComposer ledger follows the chosen budget', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    composeLeg();
  });

  it('shows the ground rows and total before a budget is chosen', () => {
    render(<MovementIntentComposer context={context()} />);
    expectGroundLedger();
  });

  it('shows the Jump total, move amount and free facing once Jump is picked, and restores ground rows on switching back', () => {
    const commit = jest.fn();
    useGameplayStore.setState({ commitComposedMovement: commit });
    render(<MovementIntentComposer context={context()} />);

    fireEvent.click(screen.getByTestId('budget-option-jump'));
    expectJumpLedger();
    // Budget chips and Lock In are unchanged: picking never commits.
    expect(screen.getByTestId('ledger-budget-jump')).toHaveTextContent(
      'Jump 5 (3 left)',
    );
    expect(screen.getByTestId('ledger-budget-walk')).toHaveTextContent(
      'Walk 5 (0 left)',
    );
    expect(commit).not.toHaveBeenCalled();
    expect(useGameplayStore.getState().movementIntent.lockedMode).toBeNull();

    fireEvent.click(screen.getByTestId('budget-option-walk'));
    expectGroundLedger();

    fireEvent.click(screen.getByTestId('budget-option-run'));
    expectGroundLedger();
  });

  it('identifies the route limit separately when Lock In charges less for the landing', () => {
    const jump = { ...allBudgets[2], jumpLandingMp: 1 };
    render(<MovementIntentComposer context={context([allBudgets[0], jump])} />);
    fireEvent.click(screen.getByTestId('budget-option-jump'));
    const summary = screen.getByTestId('movement-cost-ledger');
    expect(summary).toHaveTextContent(/Jump route\s*2 MP/);
    expect(summary).toHaveTextContent(/Landing costs 1 MP/);
    expect(summary).toHaveTextContent('Jump 5 (3 left)');
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    expect(summary).not.toHaveTextContent('Landing costs');
  });

  it('prices a forced Jump as Jump without an explicit pick', () => {
    const forcedJump = [
      { ...budget(MovementType.Walk, 3, 5), affordable: false },
      { ...budget(MovementType.Run, 5, 5), affordable: false },
      budget(MovementType.Jump, 5, 2),
    ];
    render(<MovementIntentComposer context={context(forcedJump)} />);
    expect(screen.getByTestId('budget-forced-badge-jump')).toBeInTheDocument();
    expectJumpLedger();
    expect(screen.getByTestId('movement-lock-in-btn')).toBeDisabled();
  });

  it('keeps paid standing as its own row under Jump', () => {
    // A hull-down exit already paid this phase adds 2 MP to every budget.
    const withStanding = [
      budget(MovementType.Walk, 8, 7),
      budget(MovementType.Run, 8, 7),
      budget(MovementType.Jump, 5, 4),
    ];
    render(<MovementIntentComposer context={context(withStanding)} />);
    expect(screen.getByTestId('ledger-row-paid-stand-up')).toHaveAttribute(
      'data-ledger-row-mp',
      '2',
    );
    fireEvent.click(screen.getByTestId('budget-option-jump'));
    expect(screen.getByTestId('ledger-row-paid-stand-up')).toHaveAttribute(
      'data-ledger-row-mp',
      '2',
    );
    expect(screen.getByTestId('ledger-row-0')).toHaveAttribute(
      'data-ledger-row-mp',
      '2',
    );
    expect(screen.getByTestId('movement-cost-ledger-total')).toHaveTextContent(
      '4 MP',
    );
  });
});
