/** A punch with both arms shows a roll and the damage of each arm. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackOption,
} from '@/utils/gameplay/physicalAttacks';

import { bothArmsOption } from '@/utils/gameplay/physicalAttacks/bothArms';
import { buildOption } from '@/utils/gameplay/physicalAttacks/eligibilityOptionFactory';

import { PhysicalAttackPreview } from '../PhysicalAttackPanel.preview';
import { PhysicalAttackPlanView } from '../PhysicalAttackPlanView';

const punch = (limb: 'leftArm' | 'rightArm'): IPhysicalAttackInput =>
  ({
    attackType: 'punch',
    limb,
    arm: limb === 'leftArm' ? 'left' : 'right',
    pilotingSkill: 5,
    attackerTonnage: 65,
    targetTonnage: 65,
    // The right lower arm is gone: harder to hit with, half the damage.
    componentDamage: {
      actuators: {},
      actuatorsByLocation: { right_arm: { lower_arm: true } },
    },
  }) as unknown as IPhysicalAttackInput;

const rows: readonly IPhysicalAttackOption[] = (
  ['leftArm', 'rightArm'] as const
).map((limb) => buildOption('punch', punch(limb), { allowed: true }, limb));

it('lists one row with the roll and damage of each arm', () => {
  const [both] = bothArmsOption(rows);
  render(
    <PhysicalAttackPlanView
      meleeTargets={[]}
      selectedTargetId="mech"
      onSelectTarget={jest.fn()}
      hasTarget
      options={[both]}
      onRowHover={jest.fn()}
      onRowLeave={jest.fn()}
      onDeclare={jest.fn()}
      previewedOption={null}
      preview={null}
      previewId="preview"
    />,
  );
  const labels = screen.getAllByText(/^(L|R)$/);
  expect(labels.map((el) => el.textContent)).toEqual(['L', 'R']);
  const [left, right] = rows.map(
    ({ damage, toHit }) =>
      `TN ${toHit.finalToHit}+, ${damage.targetDamage} damage`,
  );
  expect(
    screen.getByRole('group', {
      name: `Punch (Both Arms) — Left ${left} and Right ${right}`,
    }),
  ).toBeInTheDocument();
});

it('forecasts a roll for each arm and the damage of both', () => {
  render(
    <PhysicalAttackPreview
      attackInput={punch('leftArm')}
      limb="bothArms"
      onDeclare={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  expect(screen.getAllByTestId('physical-forecast-modifiers')).toHaveLength(2);
  for (const modifiers of screen.getAllByTestId(
    'physical-forecast-modifiers',
  )) {
    expect(modifiers).not.toBeVisible();
  }
  screen.getByText('Roll Details').click();
  for (const modifiers of screen.getAllByTestId(
    'physical-forecast-modifiers',
  )) {
    expect(modifiers).toBeVisible();
  }
  expect(screen.getByText('Left Arm Target Number')).toBeVisible();
  expect(screen.getByText('Right Arm Target Number')).toBeVisible();
  expect(screen.getByTestId('physical-forecast-damage')).toHaveTextContent(
    rows.map(({ damage }) => damage.targetDamage).join(' + '),
  );
  expect(
    screen.getByRole('button', { name: 'Declare Punch (Both Arms)' }),
  ).toBeEnabled();
});
