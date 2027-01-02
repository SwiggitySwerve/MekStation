import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { iNarcPodTargetKey } from '@/utils/gameplay/specialWeaponMechanics';

import {
  PhysicalAttackINarcPodSelect,
  PhysicalAttackOptionList,
  PhysicalAttackTargetList,
} from '../PhysicalAttackPanel.renderers';

it('lets the player explicitly target the pod shown by default on its carrier', () => {
  const pod = { teamId: 'blue', podType: 'homing' } as const;
  const select = jest.fn();
  render(
    <PhysicalAttackINarcPodSelect
      targetINarcPods={[pod]}
      selectedINarcPodKey={iNarcPodTargetKey(pod)}
      onSelectINarcPod={select}
    />,
  );
  const picker = screen.getByLabelText('Brush-Off pod');
  fireEvent.click(picker);
  fireEvent.click(screen.getByRole('button', { pressed: true }));
  expect(select).toHaveBeenCalledWith(iNarcPodTargetKey(pod));
  expect(picker).toHaveFocus();
});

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
      onPreview={jest.fn()}
    />,
  );
}

describe('Compact melee choices', () => {
  it('keeps roll, chance and effect in the same three columns even for a push', () => {
    renderList([
      makeOption({ finalToHit: 6 }),
      makeOption({
        attackType: 'push',
        limb: undefined,
        finalToHit: 6,
        damage: NO_DAMAGE,
      }),
    ]);
    for (const [name, result] of [
      ['Punch', 'Damage'],
      ['Push', 'moves the target 1 hex'],
    ]) {
      const button = screen.getByRole('button', { name: new RegExp(name) });
      const figures = button.querySelector('[data-melee-roll]')!;
      expect(figures).toBeInTheDocument();
      expect(figures.children).toHaveLength(3);
      expect(figures.children[0]).toContainElement(
        within(button).getByTitle('Roll Needed'),
      );
      expect(figures.children[1]).toHaveTextContent('72%');
      expect(figures.children[2]).toContainElement(
        within(button).getByTitle(result),
      );
    }
  });

  it('keeps only the selected target until the player asks to switch', () => {
    const targets = ['Atlas', 'Locust', 'Raven'].map((name) => ({
      id: name,
      name,
      carrierUnitId: name,
      position: { q: 1, r: 0 },
    }));
    const select = jest.fn();
    render(
      <PhysicalAttackTargetList
        meleeTargets={targets}
        eligibleCount={2}
        selectedTargetId="Locust"
        onSelectTarget={select}
      />,
    );
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio')).toHaveAccessibleName('Locust');
    fireEvent.click(
      screen.getByRole('button', { name: 'Change melee target' }),
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Raven' }));
    expect(select).toHaveBeenCalledWith(targets[2]);
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });
  it('puts the best hit chance first and keeps equal chances in their original order', () => {
    renderList([
      makeOption({ finalToHit: 9 }),
      makeOption({ attackType: 'kick', limb: 'rightLeg', finalToHit: 5 }),
      makeOption({ attackType: 'kick', limb: 'leftLeg', finalToHit: 5 }),
    ]);
    expect(
      screen
        .getAllByTestId(/^physical-attack-option-\w+-\w+(Arm|Leg)$/)
        .map((entry) => entry.dataset.testid),
    ).toEqual([
      'physical-attack-option-kick-rightLeg',
      'physical-attack-option-kick-leftLeg',
      'physical-attack-option-punch-leftArm',
    ]);
  });
  it('folds blocked attacks behind their count and keeps the reasons available', () => {
    renderList([
      makeOption({ finalToHit: 6 }),
      makeOption({
        attackType: 'kick',
        limb: 'rightLeg',
        finalToHit: Infinity,
        restrictionsFailed: ['HipDestroyed'],
      }),
    ]);
    expect(
      screen.getByTestId('physical-attack-option-punch-leftArm'),
    ).toBeVisible();
    expect(screen.queryByText('Hip actuator destroyed')).toBeNull();
    const more = screen.getByRole('button', { name: '1 not possible' });
    fireEvent.click(more);
    expect(screen.getByText('Hip actuator destroyed')).toBeVisible();
    fireEvent.click(more);
    expect(screen.queryByText('Hip actuator destroyed')).toBeNull();
  });
});
describe('a reason shared by every attack', () => {
  const blocked = (
    limb: 'rightLeg' | 'leftLeg',
    reason: 'TargetInsideBuilding' | 'HipDestroyed',
  ) =>
    makeOption({
      attackType: 'kick',
      limb,
      finalToHit: Infinity,
      restrictionsFailed: [reason],
    });
  const inside = blocked('rightLeg', 'TargetInsideBuilding');
  const shown = () => screen.queryAllByText('Target is inside a building');

  it('is said once without unfolding them', () => {
    renderList([inside, blocked('leftLeg', 'TargetInsideBuilding')]);
    expect(shown()).toHaveLength(1);
    expect(screen.getByRole('button')).toHaveTextContent('2 not possible');
    fireEvent.click(screen.getByRole('button'));
    expect(shown()).toHaveLength(2);
  });

  it.each([
    ['another reason', blocked('leftLeg', 'HipDestroyed')],
    ['a possible attack', makeOption({ finalToHit: 6 })],
  ])('stays folded beside %s', (_name, other) => {
    renderList([inside, other]);
    expect(shown()).toEqual([]);
  });
});
describe('PhysicalAttackOptionList TN copy', () => {
  it('explains a blocked attack once without a fictitious roll', () => {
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
    expect(row).not.toHaveTextContent(/TN blocked/);
    expect(row).not.toHaveClass('opacity-60');
    expect(row.textContent).toMatch(/Hip actuator destroyed/);
    expect(row.closest('li')?.getAttribute('aria-label')).not.toMatch(
      /infinity/i,
    );
    expect(row.closest('li')).toHaveAccessibleName(
      /disabled: Hip actuator destroyed/,
    );
    expect(
      within(row).getByRole('button', { name: /unavailable/ }),
    ).toBeDisabled();
  });

  it('offers the full set of special attacks returned by the rules without a shortcut menu', () => {
    const kinds = [
      'thrash',
      'jump-jet-attack',
      'brush-off',
      'grapple',
      'break-grapple',
      'charge',
      'dfa',
    ] as const;
    renderList([
      ...kinds.map((attackType) =>
        makeOption({ attackType, limb: undefined, finalToHit: 6 }),
      ),
      makeOption({
        attackType: 'kick',
        limb: 'leftLeg',
        finalToHit: Infinity,
        restrictionsFailed: ['HipDestroyed'],
      }),
    ]);
    for (const kind of kinds) {
      const row = screen.getByTestId(
        'physical-attack-option-' + kind + '-body',
      );
      expect(within(row).getByRole('button')).toBeEnabled();
      expect(row).toHaveTextContent(/TN 6\+ 72%/);
    }
    expect(screen.queryByText('Hip actuator destroyed')).toBeNull();
    fireEvent.click(screen.getByText('1 not possible'));
    expect(screen.getByText('Hip actuator destroyed')).toBeVisible();
  });

  it('offers previews without a competing direct declaration', () => {
    renderList([
      makeOption({ finalToHit: 6 }),
      makeOption({ finalToHit: 9, limb: 'rightArm' }),
    ]);
    const choices = screen.getAllByRole('button', { name: /^Show .* preview/ });
    expect(choices).toHaveLength(2);
    for (const choice of choices) {
      expect(choice).toBeEnabled();
      expect(choice).not.toHaveClass('bg-accent');
    }
  });

  it('keeps the real TN and damage for eligible rows', () => {
    renderList([makeOption({ finalToHit: 6 })]);
    const row = screen.getByTestId('physical-attack-option-punch-leftArm');
    expect(row.textContent).toMatch(/TN 6\+ 72% — 5 dmg/);
    expect(row.closest('li')?.getAttribute('aria-label')).toBe(
      'Punch (L Arm) — TN 6+, 5 damage',
    );
    expect(
      within(row).getByRole('button', { name: /^Show .* preview/ }),
    ).toBeEnabled();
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
      expect(
        effect.closest('button')?.querySelector('span.block:empty'),
      ).toBeNull();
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
