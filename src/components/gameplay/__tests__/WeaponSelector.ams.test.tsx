import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { WeaponSelector } from '../WeaponSelector';

const weapon = (id: string, name: string): IWeapon => ({
  id,
  name,
  shortRange: 1,
  mediumRange: 1,
  longRange: 1,
  damage: 2,
  heat: 1,
  minRange: 0,
  ammoPerTon: 12,
  destroyed: false,
});

it('lists an anti-missile system with its ammunition but not as a shot', () => {
  render(
    <WeaponSelector
      weapons={[
        weapon('ams-1', 'Anti-Missile System'),
        weapon('medium-laser-1', 'Medium Laser'),
      ]}
      rangeToTarget={1}
      selectedWeaponIds={[]}
      ammo={{ 'ams-1': 12 }}
      onToggle={() => undefined}
    />,
  );

  expect(screen.getByTestId('weapon-checkbox-ams-1')).toBeDisabled();
  expect(screen.getByTestId('weapon-automatic-ams-1')).toHaveTextContent(
    'Fires Automatically',
  );
  expect(screen.getByTestId('ammo-remaining-ams-1')).toHaveTextContent('12');
  expect(screen.getByTestId('weapon-checkbox-medium-laser-1')).toBeEnabled();
  expect(screen.getByTestId('weapon-selector-count')).toHaveTextContent(
    '(0/1 selected)',
  );
});
