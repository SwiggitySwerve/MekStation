import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import { useEquipmentStore } from '@/stores/useEquipmentStore';
import { EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isProtoMechCatalogEquipment } from '@/utils/construction/protomech/equipmentLegality';

import { useEquipmentBrowser } from '../useEquipmentBrowser';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  getEquipmentLoader().clear();
  resetEquipmentLookupService();
  await getEquipmentLookupService().initialize();
});
beforeEach(() => {
  const store = useEquipmentStore.getState();
  store.clearFilters();
  store.toggleHideUnavailable();
  store.setUnitContext(null, null, []);
  store.setEquipment(getEquipmentLookupService().getAllEquipment());
});

it.each(Object.values(UnitType))(
  'applies %s eligibility before ammo matching and paging',
  (unitType) => {
    const service = getEquipmentLookupService();
    const expectedCandidates = service.getBrowserEquipment(unitType);
    const { result } = renderHook(() => useEquipmentBrowser({ unitType }));
    const expected = useEquipmentStore
      .getState()
      .getFilteredEquipment(expectedCandidates);
    expect(result.current.filteredEquipment).toEqual(expected);
    expect(result.current.totalItems).toBe(expected.length);
    expect(result.current.paginatedEquipment).toEqual(expected.slice(0, 25));
    expect(
      expected.every(
        (item) =>
          item.allowedUnitTypes === undefined ||
          item.allowedUnitTypes.includes(unitType),
      ),
    ).toBe(true);
  },
);

it('does not retain ammunition whose only compatible launcher is not offered', () => {
  const { equipment, setEquipment } = useEquipmentStore.getState();
  setEquipment(
    equipment.filter((item) => item.category === EquipmentCategory.AMMUNITION),
  );
  const { result } = renderHook(() => useEquipmentBrowser());
  // A coolant pod is the one round that no launcher fires.
  expect(result.current.filteredEquipment.map((item) => item.id)).toEqual([
    'coolant-pod-registry',
  ]);
  expect(result.current.totalItems).toBe(1);
});

it('keeps family candidates local and resets the page when switching family without reloading', () => {
  const shared = useEquipmentStore.getState().equipment;
  const { result, rerender } = renderHook(
    ({ unitType }) => useEquipmentBrowser({ unitType }),
    { initialProps: { unitType: UnitType.BATTLEMECH } },
  );
  const mech = result.current.filteredEquipment;
  act(() => result.current.setPage(4));
  rerender({ unitType: UnitType.PROTOMECH });
  expect(result.current.currentPage).toBe(1);
  expect(
    result.current.filteredEquipment.every(isProtoMechCatalogEquipment),
  ).toBe(true);
  act(() => result.current.setSearch('Bombast Laser'));
  expect(result.current.totalItems).toBe(0);
  rerender({ unitType: UnitType.BATTLEMECH });
  expect(
    result.current.filteredEquipment.some(
      (item) => item.id === 'bombast-laser',
    ),
  ).toBe(true);
  act(() => result.current.setSearch(''));
  expect(result.current.filteredEquipment).toEqual(mech);
  expect(useEquipmentStore.getState().equipment).toBe(shared);
});

it('keeps a family page on remount and gives a new unit its own first page', () => {
  const owner = {};
  const open = (viewOwner: object) =>
    renderHook(() =>
      useEquipmentBrowser({ unitType: UnitType.BATTLEMECH, viewOwner }),
    );
  const first = open(owner);
  act(() => first.result.current.setPage(3));
  expect(first.result.current.currentPage).toBe(3);
  const page = first.result.current.paginatedEquipment;
  expect(page).toHaveLength(25);
  first.unmount();
  const other = open({});
  expect(other.result.current.currentPage).toBe(1);
  other.unmount();
  const back = open(owner);
  expect(back.result.current.currentPage).toBe(3);
  expect(back.result.current.paginatedEquipment).toEqual(page);
});
