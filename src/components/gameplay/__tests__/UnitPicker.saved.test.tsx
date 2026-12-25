import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { UnitPicker } from '../UnitPicker';

const mockLoad = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => [] }),
}));
jest.mock('@/services/units/quickGameSavedDesigns', () => ({
  listQuickGameSavedDesigns: async () => [
    {
      id: 'protomechs:custom-1',
      name: 'Basilisk Mine',
      tonnage: 5,
      currentVersion: 1,
    },
  ],
  loadQuickGameSavedDesign: (id: string) => mockLoad(id),
}));

function Side({ maxUnits }: { maxUnits: number }) {
  const [units, setUnits] = useState<readonly ISkirmishUnitSelection[]>([]);
  return (
    <UnitPicker
      side="player"
      title="Roster"
      maxUnits={maxUnits}
      selectedUnits={units}
      onAdd={(unit) => setUnits((now) => [...now, unit])}
      onRemove={() => setUnits([])}
    />
  );
}

const addButton = () =>
  screen.findByRole('button', { name: 'Add saved design Basilisk Mine' });

it('puts a saved design on the side once, under its combat reference', async () => {
  mockLoad.mockResolvedValue({ name: 'Basilisk Mine', tonnage: 5, bv: 321 });
  render(<Side maxUnits={2} />);
  fireEvent.click(await addButton());

  expect(
    await screen.findByTestId('player-selected-unit-protomechs:custom-1'),
  ).toHaveTextContent('321 BV');
  expect(mockLoad).toHaveBeenCalledWith('protomechs:custom-1');
  expect(
    screen.queryByRole('button', { name: /Add saved design/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText('Every saved design is already picked'),
  ).toBeInTheDocument();
});

it('shows why a saved design cannot join', async () => {
  mockLoad.mockRejectedValue(new Error('The saved design is unavailable.'));
  render(<Side maxUnits={2} />);
  fireEvent.click(await addButton());

  expect(
    await screen.findByText('The saved design is unavailable.'),
  ).toBeInTheDocument();
});

it('offers no saved design to a full side', async () => {
  mockLoad.mockResolvedValue({ name: 'Basilisk Mine', tonnage: 5, bv: 321 });
  render(<Side maxUnits={1} />);
  fireEvent.click(await addButton());

  await waitFor(() =>
    expect(screen.queryByText('Saved Designs')).not.toBeInTheDocument(),
  );
});
