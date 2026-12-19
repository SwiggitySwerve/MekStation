/**
 * BudgetResolver in the compact battle layout: Lock In moves into the commit
 * slot, away from the mode rows and roll warnings, so a short cost and roll
 * summary travels with it and describes it. Outside the compact surface the
 * mode rows sit beside Lock In and no summary is added. Mode rows state the
 * route's cost against the mode's capacity, visibly and in their
 * description. Every figure is read from `IBudgetOption`.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { Facing, MovementType } from '@/types/gameplay';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { FACING_LABELS } from '../../FacingPicker.model';
import { BudgetResolver } from '../BudgetResolver';

type IForecast = NonNullable<IBudgetOption['checks']>[number];

const skid: IForecast = {
  reason: 'Running on pavement while turning',
  reasonCode: 'skid',
  hex: { q: 3, r: -1 },
  step: 4,
  targetNumber: 7,
  additionalModifier: 1,
};

const walk: IBudgetOption = {
  mode: MovementType.Walk,
  budgetMp: 3,
  ledgerMp: 2,
  affordable: true,
  heatGenerated: 1,
  attackerToHitModifier: 1,
  evasion: 1,
};

const run: IBudgetOption = {
  mode: MovementType.Run,
  budgetMp: 5,
  ledgerMp: 2,
  affordable: true,
  heatGenerated: 2,
  attackerToHitModifier: 2,
  evasion: 1,
  checks: [skid],
};

function surfaceWith(
  commit: HTMLElement | null,
  desktop = false,
): React.ContextType<typeof BattleSurface> {
  return {
    desktop,
    panel: 'orders',
    hud: null,
    map: null,
    facing: null,
    menu: null,
    commit,
    inspect: () => {},
    activeId: null,
    focusedId: null,
    movementActor: null,
    canFocus: () => false,
    focusUnit: () => {},
  };
}

function renderCompact(
  pendingMode: MovementType | null,
  props: Partial<React.ComponentProps<typeof BudgetResolver>> = {},
  desktop = false,
): { commit: HTMLElement; onLockIn: jest.Mock } {
  const commit = document.createElement('div');
  commit.setAttribute('data-testid', 'commit-slot');
  document.body.appendChild(commit);
  const onLockIn = jest.fn();
  render(
    <BattleSurface.Provider value={surfaceWith(commit, desktop)}>
      <BudgetResolver
        affordableBudgets={[walk, run]}
        pendingMode={pendingMode}
        lockBlocked={false}
        onPickMode={() => {}}
        onLockIn={onLockIn}
        {...props}
      />
    </BattleSurface.Provider>,
  );
  return { commit, onLockIn };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('BudgetResolver mode rows', () => {
  it('describe the route cost against the mode capacity without renaming the option', () => {
    render(
      <BudgetResolver
        affordableBudgets={[walk, run]}
        pendingMode={null}
        lockBlocked={false}
        onPickMode={() => {}}
        onLockIn={() => {}}
      />,
    );
    const option = screen.getByTestId('budget-option-walk');
    expect(option).toHaveTextContent('2 of 3 MP');
    expect(option).toHaveAccessibleName(
      'Walk budget 3 MP; heat +1; your fire +1',
    );
    expect(option).toHaveAccessibleDescription(
      'Route uses 2 of 3 MP. Enemies need +1 to hit this unit. This unit’s attacks take +1.',
    );
  });
});

describe('Wide battle movement controls', () => {
  it('describes the chosen price, defense, heat and roll count and includes fire on each mode', () => {
    const { commit, onLockIn } = renderCompact(
      MovementType.Run,
      {
        affordableBudgets: [
          walk,
          { ...run, evasion: 0, attackerToHitModifier: 3 },
        ],
      },
      true,
    );
    const strip = within(commit).getByTestId('movement-lock-in-summary');
    expect(strip).toHaveTextContent(
      'Run 2 of 5 MP · Def +0 · Heat +2 · 1 roll',
    );
    const lock = within(commit).getByTestId('movement-lock-in-btn');
    expect(lock).toHaveAccessibleDescription(
      /Run 2 of 5 MP.*Def \+0.*Heat \+2.*1 roll/,
    );
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'title',
      'Heat +1 · Def +1 · Fire +1',
    );
    expect(screen.getByTestId('budget-option-run')).toHaveAttribute(
      'title',
      'Heat +2 · Def +0 · Fire +3',
    );
    expect(screen.getByTestId('budget-check-run-0')).toBeVisible();
    fireEvent.click(lock);
    expect(onLockIn).toHaveBeenCalledTimes(1);
    expect(onLockIn).toHaveBeenCalledWith(MovementType.Run);
  });

  it('shows the actual alternative and omits missing defense without substituting zero', () => {
    const { commit } = renderCompact(
      MovementType.Walk,
      {
        affordableBudgets: [
          {
            ...walk,
            evasion: undefined,
            heatGenerated: 0,
            attackerToHitModifier: -1,
          },
          run,
        ],
      },
      true,
    );
    const strip = within(commit).getByTestId('movement-lock-in-summary');
    expect(strip).toHaveTextContent('Walk 2 of 3 MP · Heat +0');
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'title',
      'Heat +0 · Fire -1',
    );
    expect(strip).not.toHaveTextContent(/Def|roll/);
  });

  it('never previews a stale choice by Lock In', () => {
    const { commit } = renderCompact(
      MovementType.Run,
      { affordableBudgets: [walk], lockBlocked: true },
      true,
    );
    expect(within(commit).queryByTestId('movement-lock-in-summary')).toBeNull();
    expect(within(commit).getByTestId('movement-lock-in-btn')).toBeDisabled();
    expect(screen.getByTestId('budget-consequences-walk')).toHaveTextContent(
      'Heat +1 · Def +1 · Fire +1',
    );
  });
});

describe('BudgetResolver compact Lock In summary', () => {
  it('summarises the picked mode cost, heat and rolls beside Lock In and describes it', () => {
    const { commit } = renderCompact(MovementType.Run);
    const summary = within(commit).getByTestId('movement-lock-in-summary');
    expect(summary).toHaveTextContent(
      'Run 2 of 5 MP · Def +1 · Heat +2 · 1 roll',
    );
    const lockIn = within(commit).getByTestId('movement-lock-in-btn');
    expect(lockIn).toHaveAccessibleName('Lock in movement at Run');
    expect(lockIn).toHaveAccessibleDescription(
      'Run 2 of 5 MP · Def +1 · Heat +2 · 1 roll',
    );
  });

  it('reports no roll for a mode without forecast checks', () => {
    const { commit } = renderCompact(MovementType.Walk);
    const summary = within(commit).getByTestId('movement-lock-in-summary');
    expect(summary).toHaveTextContent('Walk 2 of 3 MP · Def +1 · Heat +1');
    expect(summary).not.toHaveTextContent('roll');
  });

  it('pluralises several forecast rolls', () => {
    renderCompact(MovementType.Run, {
      affordableBudgets: [walk, { ...run, checks: [skid, skid] }],
    });
    expect(screen.getByTestId('movement-lock-in-summary')).toHaveTextContent(
      '2 rolls',
    );
  });

  it('keeps the commit semantics: Lock In still commits the picked mode once', () => {
    const { commit, onLockIn } = renderCompact(MovementType.Run);
    fireEvent.click(within(commit).getByTestId('movement-lock-in-btn'));
    expect(onLockIn).toHaveBeenCalledTimes(1);
    expect(onLockIn).toHaveBeenCalledWith(MovementType.Run);
  });

  it('adds no summary before a mode is picked, keeping the hint as the description', () => {
    const { commit } = renderCompact(null, { hint: 'Pick a mode' });
    expect(
      within(commit).queryByTestId('movement-lock-in-summary'),
    ).not.toBeInTheDocument();
    expect(
      within(commit).getByTestId('movement-lock-in-btn'),
    ).toHaveAccessibleDescription('Pick a mode');
  });

  it('adds no summary for Hold position', () => {
    const { commit } = renderCompact(null, { stationaryLockIn: true });
    expect(
      within(commit).queryByTestId('movement-lock-in-summary'),
    ).not.toBeInTheDocument();
  });

  it('adds no summary outside the compact surface, where the mode rows sit beside Lock In', () => {
    render(
      <BudgetResolver
        affordableBudgets={[walk, run]}
        pendingMode={MovementType.Run}
        lockBlocked={false}
        onPickMode={() => {}}
        onLockIn={() => {}}
      />,
    );
    expect(
      screen.queryByTestId('movement-lock-in-summary'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('movement-lock-in-btn'),
    ).not.toHaveAccessibleDescription();
  });
});

describe('Phone closed Lock In summary', () => {
  const DEFENSE = /\b(?:Def|Defense) ([+-]\d+)\b/;

  function phoneSummary(
    budget: IBudgetOption,
    facing: Facing | null = Facing.Southeast,
  ): { summary: HTMLElement; lockIn: HTMLElement; commit: HTMLElement } {
    const { commit } = renderCompact(budget.mode, {
      affordableBudgets: [walk, budget],
      finalFacing: facing,
    });
    return {
      commit,
      summary: within(commit).getByTestId('movement-lock-in-summary'),
      lockIn: within(commit).getByTestId('movement-lock-in-btn'),
    };
  }

  it('shows the picked mode exact defense with facing, heat, rolls and actual MP', () => {
    const picked: IBudgetOption = {
      ...run,
      ledgerMp: 4,
      evasion: 2,
      heatGenerated: 2,
    };
    const { summary, lockIn } = phoneSummary(picked);
    const text = summary.textContent ?? '';
    expect(text).toContain('Run 4 of 5 MP');
    expect(text).toContain(`Facing ${FACING_LABELS[Facing.Southeast]}`);
    expect(text).toContain('Heat +2');
    expect(text).toContain('1 roll');
    expect(text.match(DEFENSE)?.[1]).toBe('+2');
    expect(lockIn).toHaveAccessibleDescription(DEFENSE);
    expect(lockIn).toHaveAccessibleDescription(/Run 4 of 5 MP/);
    // The walk alternative's +1 evasion is never shown as the picked defense.
    expect(text).not.toMatch(/\b(?:Def|Defense) \+1\b/);
  });

  it('shows an exact zero defense rather than hiding it', () => {
    const { summary, lockIn } = phoneSummary({ ...run, evasion: 0 });
    expect((summary.textContent ?? '').match(DEFENSE)?.[1]).toBe('+0');
    expect(lockIn).toHaveAccessibleDescription(/\b(?:Def|Defense) \+0\b/);
  });

  it('never guesses a defense when the picked mode does not provide one', () => {
    const { summary, lockIn } = phoneSummary({ ...run, evasion: undefined });
    expect(summary).not.toHaveTextContent(/\bDef(?:ense)?\b/);
    expect(lockIn).not.toHaveAccessibleDescription(/\bDef(?:ense)?\b/);
    expect(summary).toHaveTextContent('Heat +2');
    expect(summary).toHaveTextContent('1 roll');
  });

  it('prices the route once in the commit slot', () => {
    const { commit, summary } = phoneSummary({ ...run, evasion: 1 });
    const price = (commit.textContent ?? '').match(/\d+ of \d+ MP/g) ?? [];
    expect(price).toEqual(['2 of 5 MP']);
    expect((summary.textContent ?? '').match(DEFENSE)?.[1]).toBe('+1');
  });
});
