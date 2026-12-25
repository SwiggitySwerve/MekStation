/**
 * The skirmish picker shows at most CATALOG_RESULT_LIMIT matches and says so
 * with the exact total when a filter matches more.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { UnitPicker } from '../UnitPicker';
import { CATALOG_RESULT_LIMIT, filterCatalog } from '../UnitPicker.catalog';

const mockGetIndex = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: (...args: unknown[]) => mockGetIndex(...args),
  }),
}));

const mech = (n: number, chassis = 'Atlas'): IUnitIndexEntry => ({
  id: `${chassis.toLowerCase()}-${n}`,
  family: 'battlemechs',
  chassis,
  variant: `V${n}`,
  name: `${chassis} V${n}`,
  tonnage: 100,
  bv: 1000,
  filePath: '',
  techBase: TechBase.INNER_SPHERE,
  weightClass: WeightClass.ASSAULT,
  unitType: UnitType.BATTLEMECH,
});

const catalog = [
  ...Array.from({ length: 57 }, (_, i) => mech(i)),
  ...Array.from({ length: 3 }, (_, i) => mech(i, 'Locust')),
];

function renderPicker(): void {
  mockGetIndex.mockResolvedValue(catalog);
  render(
    <UnitPicker
      side="player"
      title="Roster"
      maxUnits={4}
      selectedUnits={[]}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
    />,
  );
}

it('returns the first limit matches in order with the exact total', () => {
  const result = filterCatalog({
    catalog,
    selectedUnits: [],
    searchQuery: '',
    tonnageFilter: 'all',
  });
  expect(CATALOG_RESULT_LIMIT).toBe(50);
  expect(result.total).toBe(60);
  expect(result.entries.map((e) => e.id)).toEqual(
    catalog.slice(0, 50).map((e) => e.id),
  );
});

it('says how many of the matches are shown and how to narrow them', async () => {
  renderPicker();
  const list = await screen.findByTestId('player-catalog-list');
  expect(within(list).getAllByRole('button')).toHaveLength(50);
  expect(screen.getByTestId('player-catalog-truncated')).toHaveTextContent(
    'Showing first 50 of 60 matching units. Refine the search or weight filter to see the rest.',
  );
});

it('omits the note when every match is shown', async () => {
  renderPicker();
  await screen.findByTestId('player-catalog-list');
  fireEvent.change(screen.getByTestId('player-search-input'), {
    target: { value: 'locust' },
  });
  expect(
    within(screen.getByTestId('player-catalog-list')).getAllByRole('button'),
  ).toHaveLength(3);
  expect(
    screen.queryByTestId('player-catalog-truncated'),
  ).not.toBeInTheDocument();
});
