import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { PhysicalAttackOptionList } from '../PhysicalAttackPanel.renderers';

function makeOption(
  overrides: Partial<IPhysicalAttackOption> & {
    finalToHit: number;
  },
): IPhysicalAttackOption {
  const { finalToHit, ...rest } = overrides;
  return {
    attackType: 'punch',
    limb: 'leftArm',
    toHit: {
      baseToHit: 4,
      finalToHit,
      modifiers: [],
      allowed: Number.isFinite(finalToHit),
    },
    damage: {
      targetDamage: 5,
      attackerDamage: 0,
      targetPSR: false,
      attackerPSR: false,
      attackerPSRModifier: 0,
      hitTable: 'punch',
      targetDisplaced: false,
    },
    selfRisk: {
      damageToAttacker: 0,
      pilotingSkillRoll: null,
      onMiss: 'None',
    },
    restrictionsFailed: [],
    ...rest,
  } as IPhysicalAttackOption;
}

function renderList(options: readonly IPhysicalAttackOption[]): void {
  render(
    <PhysicalAttackOptionList
      options={options}
      hasTarget
      onRowHover={jest.fn()}
      onRowLeave={jest.fn()}
      onDeclare={jest.fn()}
    />,
  );
}

describe('PhysicalAttackOptionList TN copy', () => {
  it('shows a blocked TN instead of "Infinity" for non-finite rows, keeping the reason', () => {
    renderList([
      makeOption({
        attackType: 'kick',
        limb: 'rightLeg',
        finalToHit: Number.POSITIVE_INFINITY,
        restrictionsFailed: ['HipDestroyed'],
      }),
    ]);
    const row = screen.getByTestId('physical-attack-option-kick-rightLeg');
    expect(row.textContent).not.toMatch(/infinity/i);
    expect(row.textContent).toMatch(/TN blocked/);
    expect(row.textContent).toMatch(/Hip actuator destroyed/);
    expect(row.closest('li')?.getAttribute('aria-label')).not.toMatch(
      /infinity/i,
    );
    expect(row.closest('li')?.getAttribute('aria-label')).toMatch(
      /TN blocked.*disabled: Hip actuator destroyed/,
    );
    expect(within(row).getByRole('button', { name: /Declare/ })).toBeDisabled();
  });

  it('keeps the real TN and damage for eligible rows', () => {
    renderList([makeOption({ finalToHit: 6 })]);
    const row = screen.getByTestId('physical-attack-option-punch-leftArm');
    expect(row.textContent).toMatch(/TN 6\+ — 5 dmg/);
    expect(row.closest('li')?.getAttribute('aria-label')).toBe(
      'Punch (L Arm) — TN 6+, 5 damage',
    );
    expect(within(row).getByRole('button', { name: /Declare/ })).toBeEnabled();
  });
});
