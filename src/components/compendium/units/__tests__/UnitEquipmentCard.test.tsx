import { act, render, screen } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import { UnitEquipmentCard } from '../UnitEquipmentCard';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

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

it('writes the catalog name once the catalog has loaded', async () => {
  const equipment = ['lb-10-x-ac', 'clan-er-ppc'].map((id) => ({
    id,
    location: 'LEFT_ARM',
  }));
  render(<UnitEquipmentCard unit={{ id: 'unit', tonnage: 50, equipment }} />);
  await act(() => getEquipmentRegistry().initialize());

  const names = screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.firstElementChild?.textContent);
  expect(names).toEqual(['LB 10-X AC', 'ER PPC (Clan)']);
});
