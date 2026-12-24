import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { PhysicalAttackOptionList } from '../PhysicalAttackPanel.renderers';

const NO_DAMAGE: IPhysicalAttackOption['damage'] = {
  targetDamage: 0,
  attackerDamage: 0,
  targetPSR: false,
  attackerPSR: false,
  attackerPSRModifier: 0,
  hitTable: 'normal',
  targetDisplaced: false,
};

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

  it('shows damage as an icon beside its number', () => {
    renderList([makeOption({ finalToHit: 6 })]);
    expect(screen.getByTitle('Damage')).toHaveTextContent('5 dmg');
    expect(screen.getByTitle('Damage').querySelector('svg')).not.toBeNull();
  });

  it.each([
    ['pheromone-gas', '+1', 'the target needs 1 more to hit'],
    ['push', '1', 'moves the target 1 hex'],
  ] as const)(
    'shows what %s does instead of no damage',
    (type, value, words) => {
      renderList([
        {
          ...makeOption({ attackType: type, finalToHit: 6 }),
          damage: NO_DAMAGE,
        },
      ]);
      const effect = screen.getByTitle(new RegExp(words));
      expect(effect.querySelector('b')).toHaveTextContent(value);
      expect(effect.querySelector('svg')).not.toBeNull();
      expect(screen.queryByText(/dmg/)).toBeNull();
      expect(
        screen.getByRole('group', { name: new RegExp(words) }),
      ).toBeInTheDocument();
    },
  );

  it('leaves out the damage of an attack that does none', () => {
    renderList([
      {
        ...makeOption({ attackType: 'trip', finalToHit: 6 }),
        damage: NO_DAMAGE,
      },
    ]);
    const row = screen.getByRole('group', { name: /no damage/ });
    expect(row.textContent).not.toMatch(/dmg/);
  });
});
