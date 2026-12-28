/** A punch with both arms shows a roll and the damage of each arm. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackOption,
} from '@/utils/gameplay/physicalAttacks';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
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
      actuatorsByLocation: { right_arm: { [ActuatorType.LOWER_ARM]: true } },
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
  const modifiers = screen.getByTestId('physical-forecast-modifiers');
  expect(modifiers).not.toBeVisible();
  screen.getByText('Roll Details').click();
  expect(modifiers).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Left Arm' })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Right Arm' })).toBeVisible();
  expect(screen.getAllByRole('rowheader', { name: 'Base' })).toHaveLength(1);
  // Only the right arm has a damaged actuator.
  expect(
    Array.from(modifiers.querySelectorAll('tr')).some(
      (row) =>
        row.cells[1]?.textContent === '—' &&
        row.cells[2]?.textContent?.startsWith('+'),
    ),
  ).toBe(true);
  expect(screen.getByText('Left Arm Target Number')).toBeVisible();
  expect(screen.getByText('Right Arm Target Number')).toBeVisible();
  expect(screen.getByTestId('physical-forecast-damage')).toHaveTextContent(
    rows.map(({ damage }) => damage.targetDamage).join(' + '),
  );
  expect(
    screen.getByRole('button', { name: 'Declare Punch (Both Arms)' }),
  ).toBeEnabled();
});
