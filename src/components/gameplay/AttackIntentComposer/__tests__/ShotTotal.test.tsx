import { render, screen } from '@testing-library/react';
import React from 'react';

import { ShotTotal } from '../ShotTotal';

it('keeps both heat risks readable and compact across safe, roll and automatic states', () => {
  const props = {
    ledger: {
      totals: { weaponHeat: 17, expectedDamage: 0 },
      projectedHeat: 17,
      chips: [
        {
          id: 'shutdown',
          label: 'Shutdown',
          state: 'risk',
          targetNumber: 4,
          detail: 'TN 4 to avoid',
        },
        {
          id: 'ammo',
          label: 'Ammo',
          state: 'safe',
          targetNumber: 0,
          detail: 'Safe below heat 19 (at 17)',
        },
      ],
    },
    names: new Map(),
    groups: [],
    canFire: false,
    hint: null,
    holdDisabled: false,
    onFire: jest.fn(),
    onHold: jest.fn(),
  } as unknown as React.ComponentProps<typeof ShotTotal>;
  const { rerender } = render(<ShotTotal {...props} />);
  const power = screen.getByTestId('ledger-chip-shutdown');
  const ammo = screen.getByTestId('ledger-chip-ammo');
  expect(power.querySelector('svg')).toBeInTheDocument();
  expect(ammo.querySelector('svg')).toBeInTheDocument();
  expect(power).toHaveAccessibleName('Shutdown TN 4 to avoid');
  expect(power.textContent).toBe('4+');
  expect(ammo.querySelector('[data-icon-name="check"]')).toBeInTheDocument();
  expect(ammo).toHaveAccessibleName(/Ammo Safe below heat 19/);
  rerender(
    <ShotTotal
      {...props}
      ledger={{
        ...props.ledger,
        chips: [
          {
            id: 'shutdown',
            state: 'auto',
            targetNumber: Infinity,
            label: 'Shutdown',
            detail: 'Automatic shutdown',
          },
        ],
      }}
    />,
  );
  expect(power).toHaveAccessibleName(/Automatic shutdown/);
  expect(power).toHaveTextContent('!');
});
