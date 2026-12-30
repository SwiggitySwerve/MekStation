/**
 * The local battle panel offers the hand weapon a catalog 'Mech carries, and
 * declaring it reaches the battle.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { closeQuarters, declared } from '@/engine/__tests__/meleeBattle';
import { hasMoved } from '@/engine/__tests__/unitCircumstances';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import { MovementType } from '@/types/gameplay';

import { PhysicalAttackPanel } from '../PhysicalAttackPanel';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CENTURION =
  "battlemechs/3-succession-wars/standard/Centurion CN9-YLW 'Yen Lo Wang'";
const SPATHA = 'battlemechs/4-clan-invasion/standard/Spatha SP1-X';

/** The panel on an attacker standing beside an Atlas that has moved. */
function renderPanel(attacker: string) {
  const { session } = closeQuarters(attacker, ATLAS);
  for (const id of ['target', 'attacker']) {
    hasMoved(session, id, MovementType.Stationary, 0);
  }
  session.completePhysicalAttack('target');
  useGameplayStore.setState({
    session: session.getSession(),
    interactiveSession: session,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'attacker' },
  });
  usePhysicalAttackPlanStore.getState().setPhysicalAttackTarget('target');
  render(<PhysicalAttackPanel />);
  return session;
}

beforeEach(() => {
  useGameplayStore.getState().reset();
  usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
});

it.each([
  ['Hatchet (L Arm)', CENTURION, 'hatchet', 'leftArm', 4, 10],
  ['Sword (R Arm)', SPATHA, 'sword', 'rightArm', 3, 7],
])(
  'offers %s and declares it',
  (label, unit, attackType, limb, toHit, damage) => {
    const session = renderPanel(unit);
    const row = screen.getByTestId(
      `physical-attack-option-${attackType}-${limb}`,
    );
    expect(row).toHaveTextContent(label);
    expect(row).toHaveTextContent(`${damage} dmg`);

    fireEvent.click(
      screen.getByTestId(
        `physical-attack-preview-toggle-${attackType}-${limb}`,
      ),
    );

    expect(declared(session.getSession().events)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(declared(session.getSession().events)).toMatchObject([
      { attackType, limb, toHitNumber: toHit },
    ]);
  },
);

it('offers no hand weapon to a Mek without one', () => {
  renderPanel(ATLAS);
  expect(
    screen.getByTestId('physical-attack-option-punch-leftArm'),
  ).toBeInTheDocument();
  expect(
    screen.queryByTestId(/physical-attack-option-(hatchet|sword|mace|lance)/),
  ).not.toBeInTheDocument();
});
