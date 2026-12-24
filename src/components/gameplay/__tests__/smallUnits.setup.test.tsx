/** Picking a platoon or a squad before a battle. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { UnitSelector } from '@/components/force/UnitSelector';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { SmallUnitLine } from '../smallUnitLine';
import { CatalogResults } from '../UnitPicker.parts';
import { SelectedUnitsList } from '../UnitPicker.roster';

const RECORDS: Record<string, object> = {
  'infantry:foot': { motionType: 'JUMP', platoon: { totalTroopers: 21 } },
  'battlearmor:suit': { squadSize: 5, weightClass: 'PAL' },
};
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (reference: string) => RECORDS[reference] ?? null,
  }),
}));

const entry = (
  family: 'infantry' | 'battlearmor',
  id: string,
  tonnage: number,
): IUnitIndexEntry => ({
  id,
  family,
  chassis: id,
  variant: 'A',
  name: id,
  tonnage,
  filePath: '',
  techBase: TechBase.INNER_SPHERE,
  weightClass: WeightClass.LIGHT,
  unitType: family === 'infantry' ? UnitType.INFANTRY : UnitType.BATTLE_ARMOR,
});

it('lists a platoon by troopers and motion, a squad by size and class', async () => {
  render(
    <CatalogResults
      side="player"
      title="Roster"
      isLoading={false}
      loadError={null}
      filteredCatalog={{
        entries: [
          entry('infantry', 'foot', 0),
          entry('battlearmor', 'suit', 5),
        ],
        total: 2,
        page: 0,
      }}
      onAdd={jest.fn()}
    />,
  );
  expect(await screen.findByText(/21 Troopers · Jump/)).toBeInTheDocument();
  expect(await screen.findByText(/5 Troopers · PA\(L\)/)).toBeInTheDocument();
  expect(screen.queryByText(/\d+T\b/)).toBeNull();
});

it('keeps the same line on the chosen roster', async () => {
  render(
    <SelectedUnitsList
      side="player"
      selectedUnits={[
        {
          unitId: 'infantry:foot',
          designation: 'foot A',
          tonnage: 0,
          bv: 0,
          pilot: null,
        },
      ]}
      onRemove={jest.fn()}
    />,
  );
  expect(await screen.findByText(/21 Troopers · Jump/)).toBeInTheDocument();
  expect(screen.queryByText(/0T/)).toBeNull();
});

it('leaves other units to their own tonnage text', () => {
  render(<SmallUnitLine reference="atlas-as7-d" fallback="100T" />);
  expect(screen.getByText('100T')).toBeInTheDocument();
});

it('shows no tonnage for a platoon or squad in the force unit list', () => {
  const info = {
    chassis: 'x',
    model: 'y',
    techBase: 'IS' as const,
    weightClass: 'Light' as const,
  };
  render(
    <UnitSelector
      isOpen
      onClose={jest.fn()}
      onSelect={jest.fn()}
      units={[
        {
          ...info,
          id: 'infantry:foot',
          family: 'infantry',
          name: 'Foot',
          tonnage: 0,
        },
        {
          ...info,
          id: 'battlearmor:suit',
          family: 'battlearmor',
          name: 'Suit',
          tonnage: 5,
        },
      ]}
    />,
  );
  expect(screen.getByText('Platoon')).toBeInTheDocument();
  expect(screen.getByText('5 Troopers')).toBeInTheDocument();
  expect(screen.getByText('Battle Armor')).toBeInTheDocument();
  expect(screen.queryByText('0t')).toBeNull();
  expect(screen.queryByText('5t')).toBeNull();
  fireEvent.click(screen.getByText('Foot'));
});
