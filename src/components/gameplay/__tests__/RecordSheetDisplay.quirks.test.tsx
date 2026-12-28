/** A battle's record sheet names the quirks the unit's state holds. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { weaponStatusFromEngineWeapon } from '@/stores/weaponStatus';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers';

import { RecordSheetDisplay } from '../RecordSheetDisplay';

const BELLEROPHON =
  'battlemechs/1-age-of-war/standard/Bellerophon BEL-1X' as const;

function sheet(optionalRules: readonly string[]) {
  const { session, attacker } = catalogBattle(
    BELLEROPHON,
    1,
    undefined,
    optionalRules,
  );
  return render(
    <RecordSheetDisplay
      unitName="Bellerophon"
      designation="BEL-1X"
      state={session.getSession().currentState.units[attacker.id]}
      maxArmor={{}}
      maxStructure={{}}
      weapons={attacker.weapons.map((weapon) =>
        weaponStatusFromEngineWeapon(weapon, ''),
      )}
      pilotName="Regular"
      gunnery={4}
      piloting={5}
      heatSinks={10}
    />,
  );
}

it('names the quirks of the unit and of its weapons, good and bad', () => {
  sheet([]);

  const disclosure = screen.getByText('Quirks').closest('summary')!;
  expect(disclosure).toBeVisible();
  expect(disclosure.parentElement).not.toHaveAttribute('open');
  expect(screen.getByText('Prototype')).not.toBeVisible();
  fireEvent.click(disclosure);
  expect(screen.getByText('Prototype')).toBeVisible();
  const prototype = screen.getByText('Prototype').closest('li')!;
  expect(prototype).toHaveAttribute('data-tone', 'Bad');
  expect(prototype).toHaveTextContent('+2 on critical hit rolls against it');
  const cowl = screen.getByText('Cowl').closest('li')!;
  expect(cowl).toHaveAttribute('data-tone', 'Good');
  expect(cowl).toHaveTextContent('Stops the first 3 damage to the head');
  const weapons = within(screen.getByRole('list', { name: 'Weapon quirks' }));
  expect(weapons.getAllByText('EM Interference').length).toBeGreaterThan(0);
  expect(
    weapons.getAllByText('Large Laser — Right Arm').length,
  ).toBeGreaterThan(0);
});

it('shows no quirks in a battle played without them', () => {
  sheet([QUIRKS_OFF]);
  expect(screen.queryByText('Quirks')).not.toBeInTheDocument();
});
