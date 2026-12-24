import { render, screen } from '@testing-library/react';

import { UnitEquipmentCard } from '../UnitEquipmentCard';

it('writes weapon families in capitals when only the id gives a name', () => {
  const equipment = ['atm-12', 'clan-er-ppc', 'made-up-pod'].map((id) => ({
    id,
    location: 'LEFT_ARM',
  }));
  render(<UnitEquipmentCard unit={{ id: 'unit', tonnage: 50, equipment }} />);

  const names = screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.firstElementChild?.textContent);
  expect(names[0]).toBe('ATM 12');
  expect(names[1]).toMatch(/ER PPC/);
  expect(names[2]).toBe('Made Up Pod');
});
