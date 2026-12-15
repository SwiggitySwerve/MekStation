import { act, renderHook } from '@testing-library/react';
import React from 'react';

import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { useEquipmentStore } from '@/stores/useEquipmentStore';
import { createNewUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';

import { useEquipmentBrowser } from '../useEquipmentBrowser';

/** @spec openspec/specs/equipment-browser/spec.md */
const weapon: IEquipmentItem = {
  id: 'ac-10',
  name: 'AC/10',
  category: EquipmentCategory.BALLISTIC_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 12,
  criticalSlots: 7,
  costCBills: 200000,
  battleValue: 123,
  introductionYear: 2460,
};
const ammo = {
  ...weapon,
  id: 'ac-10-ammo',
  name: 'AC/10 Ammo',
  category: EquipmentCategory.AMMUNITION,
  compatibleWeaponIds: ['ac-10'],
};
const otherWeapon: IEquipmentItem = { ...weapon, id: 'ac-5', name: 'AC/5' };
const otherAmmo = {
  ...ammo,
  id: 'ac-5-ammo',
  name: 'AC/5 Ammo',
  compatibleWeaponIds: ['ac-5'],
};
const makeUnit = () =>
  createNewUnitStore({
    name: 'Catalog test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });

beforeEach(() => {
  localStorage.clear();
  const store = useEquipmentStore.getState();
  store.clearFilters();

  store.setUnitContext(null, null, []);
  store.setEquipment([weapon, otherWeapon, ammo, otherAmmo]);
});

it('refreshes filtered results and pagination immediately after real weapon edits and undo/redo', () => {
  const unit = makeUnit();
  const { result } = renderHook(() => useEquipmentBrowser(), {
    wrapper: ({ children }) => (
      <UnitStoreContext.Provider value={unit}>
        {children}
      </UnitStoreContext.Provider>
    ),
  });
  act(() => result.current.toggleHideAmmoWithoutWeapon());
  const visibleAmmo = () =>
    result.current.paginatedEquipment
      .filter((item) => item.category === EquipmentCategory.AMMUNITION)
      .map((item) => item.id);
  let instanceId = '';
  act(() => {
    instanceId = unit.getState().addEquipment(weapon);
  });
  expect(visibleAmmo()).toEqual([ammo.id]);
  expect(result.current.totalItems).toBe(3);
  act(() => unit.getState().removeEquipment(instanceId));
  expect(visibleAmmo()).toEqual([]);
  act(() => getUnitEditHistory(unit).getState().undo());
  expect(visibleAmmo()).toEqual([ammo.id]);
  act(() => getUnitEditHistory(unit).getState().redo());
  expect(visibleAmmo()).toEqual([]);
});

it('updates the selected unit and availability without an extra filter interaction', () => {
  const one = makeUnit(),
    two = makeUnit();
  one.getState().addEquipment(weapon);
  two.getState().addEquipment(otherWeapon);
  let active = one;
  const { result, rerender } = renderHook(() => useEquipmentBrowser(), {
    wrapper: ({ children }) => (
      <UnitStoreContext.Provider value={active}>
        {children}
      </UnitStoreContext.Provider>
    ),
  });
  act(() => result.current.toggleHideAmmoWithoutWeapon());
  expect(result.current.filteredEquipment.map((item) => item.id)).toContain(
    ammo.id,
  );
  active = two;
  rerender();
  act(() => result.current.toggleHideAmmoWithoutWeapon());
  expect(result.current.filteredEquipment.map((item) => item.id)).toContain(
    otherAmmo.id,
  );
  expect(result.current.filteredEquipment.map((item) => item.id)).not.toContain(
    ammo.id,
  );
  act(() => {
    two.getState().setYear(2400);
  });
  expect(result.current.totalItems).toBe(0);
  expect(result.current.paginatedEquipment).toEqual([]);
});

it('updates numeric constraints and keeps row counts and pages in agreement', () => {
  const { result } = renderHook(() => useEquipmentBrowser());
  act(() => useEquipmentStore.getState().setMaxWeight(1));
  expect(result.current.filteredEquipment).toEqual([]);
  expect(result.current.paginatedEquipment).toEqual([]);
  expect(result.current.totalItems).toBe(0);
  act(() => result.current.goToLastPage());
  expect(result.current.currentPage).toBe(1);
  act(() => useEquipmentStore.getState().setMaxWeight(null));
  expect(result.current.totalItems).toBe(4);
});

it('keeps the current page through weapon edits and clamps only when the last page disappears', () => {
  const unit = makeUnit();
  const { result } = renderHook(() => useEquipmentBrowser(), {
    wrapper: ({ children }) => (
      <UnitStoreContext.Provider value={unit}>
        {children}
      </UnitStoreContext.Provider>
    ),
  });
  act(() => {
    result.current.setPageSize(1);
    result.current.toggleHideAmmoWithoutWeapon();
  });
  let first = '';
  act(() => {
    first = unit.getState().addEquipment(weapon);
  });
  act(() => result.current.setPage(3));
  expect(result.current.totalPages).toBe(3);
  let second = '';
  act(() => {
    second = unit.getState().addEquipment(otherWeapon);
  });
  expect(result.current.currentPage).toBe(3);
  expect(result.current.totalPages).toBe(4);
  act(() => unit.getState().removeEquipment(first));
  expect(result.current.currentPage).toBe(3);
  act(() => unit.getState().removeEquipment(second));
  expect(result.current.currentPage).toBe(2);
  expect(result.current.paginatedEquipment).toEqual(
    result.current.filteredEquipment.slice(1),
  );
  act(() => getUnitEditHistory(unit).getState().undo());
  expect(result.current.currentPage).toBe(2);
  act(() => unit.getState().setYear(3040));
  expect(result.current.currentPage).toBe(1);
});

it('isolates each open editor and restores its filters, sort and page on remount', () => {
  const one = makeUnit(),
    two = makeUnit();
  const shared = useEquipmentStore.getState().equipment;
  let active = one;
  const open = () =>
    renderHook(() => useEquipmentBrowser(), {
      wrapper: ({ children }) => (
        <UnitStoreContext.Provider value={active}>
          {children}
        </UnitStoreContext.Provider>
      ),
    });
  const first = open();
  const before = one.getState();
  act(() => {
    first.result.current.setSearch('AC/');
    first.result.current.selectCategory(
      EquipmentCategory.BALLISTIC_WEAPON,
      false,
    );
    first.result.current.setSort('weight');
    first.result.current.setPageSize(1);
    first.result.current.setPage(2);
  });
  expect(one.getState()).toBe(before);
  expect(first.result.current.currentPage).toBe(2);
  active = two;
  first.rerender();
  expect(first.result.current.search).toBe('');
  expect(first.result.current.activeCategories.size).toBe(0);
  expect(first.result.current.sortColumn).toBe('name');
  expect(first.result.current.currentPage).toBe(1);
  expect(first.result.current.pageSize).toBe(25);
  expect(first.result.current.equipment).toBe(shared);
  act(() => first.result.current.setSearch('Ammo'));
  first.unmount();
  active = one;
  const restored = open().result;
  expect(restored.current).toMatchObject({
    search: 'AC/',
    sortColumn: 'weight',
    currentPage: 2,
    pageSize: 1,
    totalItems: 2,
  });
  expect(
    restored.current.activeCategories.has(EquipmentCategory.BALLISTIC_WEAPON),
  ).toBe(true);
  expect(restored.current.equipment).toBe(shared);
  expect(useEquipmentStore.getState().filters.search).toBe('');
});

it('keeps non-mech views separate without creating a copy of the inventory', () => {
  const fighter = {},
    squad = {};
  const { result, rerender } = renderHook(
    (viewOwner) => useEquipmentBrowser({ viewOwner }),
    { initialProps: fighter },
  );
  act(() => result.current.setSearch('AC/5'));
  rerender(squad);
  expect(result.current.search).toBe('');
  rerender(fighter);
  expect(result.current.search).toBe('AC/5');
  expect(result.current.equipment).toBe(useEquipmentStore.getState().equipment);
});
