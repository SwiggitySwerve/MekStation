/** A battle's record sheet names the quirks the unit's state holds. */
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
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
      weapons={attacker.weapons.map((weapon) => ({
        id: weapon.id,
        name: weapon.name,
        location: weapon.location ?? '',
        destroyed: false,
        firedThisTurn: false,
        heat: weapon.heat,
        damage: weapon.damage,
        ranges: {
          short: weapon.shortRange,
          medium: weapon.mediumRange,
          long: weapon.longRange,
        },
      }))}
      pilotName="Regular"
      gunnery={4}
      piloting={5}
      heatSinks={10}
    />,
  );
}

it('names the quirks of the unit and of its weapons, good and bad', () => {
  sheet([]);

  const prototype = screen.getByText('Prototype').closest('li')!;
  expect(prototype).toHaveAttribute('data-tone', 'Bad');
  expect(prototype).toHaveTextContent('+2 on critical hit rolls against it');
  const cowl = screen.getByText('Cowl').closest('li')!;
  expect(cowl).toHaveAttribute('data-tone', 'Good');
  expect(cowl).toHaveTextContent('Stops the first 3 damage to the head');
  const weapons = within(screen.getByRole('list', { name: 'Weapon quirks' }));
  expect(weapons.getAllByText('EM Interference').length).toBeGreaterThan(0);
  expect(weapons.getAllByText(/Large Laser — /).length).toBeGreaterThan(0);
});

it('shows no quirks in a battle played without them', () => {
  sheet([QUIRKS_OFF]);
  expect(screen.queryByText('Quirks')).not.toBeInTheDocument();
});
