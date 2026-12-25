import { act, renderHook } from '@testing-library/react';

import { splitLoadout } from '@/components/customizer/equipment/GlobalLoadoutTray.helpers';
import { getEquipmentNeedingPlacement } from '@/components/customizer/tabs/CriticalSlotsTab.placement';
import { useUnitEditorLoadout } from '@/components/customizer/UnitEditorWithRoutingLoadout';
import { useUnitEditorRoutingStats } from '@/components/customizer/UnitEditorWithRoutingStats';
import { previewCatalogEquipmentPlacement } from '@/stores/unit/catalogEquipmentPlacement';
import { createNewUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction';
import { CockpitType } from '@/types/construction/CockpitType';
import { TechBase, RulesLevel } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';

const laser = {
  id: 'small-laser',
  name: 'Small Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 0.5,
  criticalSlots: 1,
  costCBills: 11250,
  battleValue: 9,
  introductionYear: 2300,
};

test('computer compatibility follows the installed mount, including ammo aliases', () => {
  const store = createNewUnitStore({
    name: 'Computer eligibility',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const add = store.getState().addEquipment;
  add(laser);
  add({ ...laser, category: EquipmentCategory.AMMUNITION });
  add({
    ...laser,
    id: 'machine-gun',
    category: EquipmentCategory.BALLISTIC_WEAPON,
  });
  const { result } = renderHook(() =>
    useUnitEditorLoadout({ ...store.getState(), unitId: store.getState().id }),
  );
  expect(
    result.current.loadoutEquipment.map(
      (item) => item.targetingComputerCompatible,
    ),
  ).toEqual([true, false, false]);
});

test.each([
  [CockpitType.SMALL, 4],
  [CockpitType.TORSO_MOUNTED, 2],
  [CockpitType.SMALL_COMMAND_CONSOLE, 5],
] as const)('quick assign honors the %s cockpit head', (cockpit, slot) => {
  const store = createNewUnitStore({
    name: 'Cockpit placement',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  store.getState().setCockpitType(cockpit);
  const id = store.getState().addEquipment(laser);
  const { result } = renderHook(() =>
    useUnitEditorLoadout({ ...store.getState(), unitId: store.getState().id }),
  );
  act(() => result.current.handleQuickAssign(id, MechLocation.HEAD));
  expect(store.getState().equipment[0].slots).toEqual([slot]);
});

test('biped quick assign only offers its eight actual locations', () => {
  const store = createNewUnitStore({
    name: 'Placement test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const id = store.getState().addEquipment(laser);
  const { result } = renderHook(() =>
    useUnitEditorLoadout({
      ...store.getState(),
      unitId: store.getState().id,
    }),
  );
  act(() => result.current.handleSelectEquipment(id));
  expect(
    result.current.availableLocations.map((item) => item.location),
  ).toEqual(
    expect.arrayContaining([
      MechLocation.HEAD,
      MechLocation.CENTER_TORSO,
      MechLocation.LEFT_TORSO,
      MechLocation.RIGHT_TORSO,
      MechLocation.LEFT_ARM,
      MechLocation.RIGHT_ARM,
      MechLocation.LEFT_LEG,
      MechLocation.RIGHT_LEG,
    ]),
  );
  expect(result.current.availableLocations).toHaveLength(8);
});

test('location-only imported equipment stays visible as needing placement', () => {
  const store = createNewUnitStore({
    name: 'Placement test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const id = store.getState().addEquipment(laser);
  store.setState({
    equipment: store.getState().equipment.map((item) => ({
      ...item,
      location: MechLocation.LEFT_ARM,
      slots: undefined,
    })),
  });
  const { result } = renderHook(() =>
    useUnitEditorLoadout({
      ...store.getState(),
      unitId: store.getState().id,
    }),
  );
  expect(
    result.current.loadoutEquipment.find((item) => item.instanceId === id)
      ?.isAllocated,
  ).toBe(false);
});

test('the loadout and the header count what Critical Slots still has to place', () => {
  const store = createNewUnitStore({
    name: 'Placement test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const { addEquipment, updateEquipmentLocation } = store.getState();
  const [arm, shared] = [addEquipment(laser), addEquipment(laser)];
  addEquipment(laser);
  // Two lasers in one slot: the second still needs a place of its own.
  updateEquipmentLocation(arm, MechLocation.LEFT_ARM, [4]);
  store.setState({
    equipment: store
      .getState()
      .equipment.map((item) =>
        item.instanceId === shared
          ? { ...item, location: MechLocation.LEFT_ARM, slots: [4] }
          : item,
      ),
  });
  const state = store.getState();
  const toPlace = getEquipmentNeedingPlacement(
    state.equipment,
    state.configuration,
    state.engineType,
    state.engineRating,
    state.gyroType,
    state.armActuators,
    state.cockpitType,
    state.tonnage,
  );
  expect(toPlace.length).toBeGreaterThan(1);
  const { result } = renderHook(() => ({
    loadout: useUnitEditorLoadout({ ...state, unitId: state.id }),
    stats: useUnitEditorRoutingStats({
      ...state,
      unitName: state.name,
      validation: { status: 'valid', errorCount: 0, warningCount: 0 },
    }),
  }));
  expect(
    splitLoadout(result.current.loadout.loadoutEquipment, false).unassigned,
  ).toHaveLength(toPlace.length);
  expect(result.current.stats.mobileLoadoutStats.unassignedCount).toBe(
    toPlace.length,
  );
});

test('selection clears when the active unit changes even if the instance id is shared', () => {
  const store = createNewUnitStore({
    name: 'First unit',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const id = store.getState().addEquipment(laser);
  const sharedOptions = store.getState();
  const { result, rerender } = renderHook(
    ({ unitId }) =>
      useUnitEditorLoadout({
        ...sharedOptions,
        unitId,
      }),
    { initialProps: { unitId: 'unit-a' } },
  );

  act(() => result.current.handleSelectEquipment(id));
  expect(result.current.selectedEquipmentId).toBe(id);

  rerender({ unitId: 'unit-b' });

  expect(result.current.selectedEquipmentId).toBeNull();
});

describe('the catalog and the loadout agree on each single-location choice', () => {
  const arm = MechLocation.LEFT_ARM;
  function fixture() {
    const store = createNewUnitStore({
      name: 'Fit',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    const updateEquipmentLocation = jest.fn(
      store.getState().updateEquipmentLocation,
    );
    return {
      store,
      updateEquipmentLocation,
      render: () =>
        renderHook(() =>
          useUnitEditorLoadout({
            ...store.getState(),
            unitId: store.getState().id,
            updateEquipmentLocation,
          }),
        ),
    };
  }

  test.each([
    ['open', laser],
    ['zero slots', { ...laser, id: 'zero', criticalSlots: 0 }],
    [
      'restricted',
      {
        ...laser,
        id: 'case',
        name: 'CASE',
        category: EquipmentCategory.MISC_EQUIPMENT,
      },
    ],
    ['cannot span locations', { ...laser, id: 'long', criticalSlots: 10 }],
  ] as const)('%s', (_, item) => {
    const { store, render, updateEquipmentLocation } = fixture();
    const preview = previewCatalogEquipmentPlacement(item, store.getState());
    expect(preview.locations).toHaveLength(8);
    const id = store.getState().addEquipment(item);
    const { result } = render();
    const options = result.current.getAvailableLocationsForEquipment(id);
    expect(
      options.map(({ location, availableSlots, canFit }) => ({
        location,
        availableSlots,
        canFit,
      })),
    ).toEqual(
      preview.locations.map(({ location, availableSlots, canFit }) => ({
        location,
        availableSlots,
        canFit,
      })),
    );
    const target = preview.locations.find((option) => option.location === arm)!;
    act(() => result.current.handleQuickAssign(id, arm));
    if (target.canFit) {
      expect(updateEquipmentLocation).toHaveBeenCalledWith(
        id,
        arm,
        target.assignment?.slots,
        undefined,
        undefined,
      );
      expect(store.getState().equipment.at(-1)?.slots).toEqual(
        target.assignment?.slots,
      );
    } else {
      expect(updateEquipmentLocation).not.toHaveBeenCalled();
    }
  });

  test('fragmented space cannot take the item even when its total slot count fits', () => {
    const { store, render, updateEquipmentLocation } = fixture();
    const occupied = store.getState().addEquipment(laser);
    store.getState().updateEquipmentLocation(occupied, arm, [7]);
    const item = { ...laser, criticalSlots: 6 };
    const preview = previewCatalogEquipmentPlacement(item, store.getState());
    const id = store.getState().addEquipment(item);
    const { result } = render();
    const option = result.current
      .getAvailableLocationsForEquipment(id)
      .find(({ location }) => location === arm)!;
    expect(option.availableSlots).toBeGreaterThanOrEqual(item.criticalSlots);
    expect(option.canFit).toBe(false);
    expect(
      preview.locations.find(({ location }) => location === arm)?.canFit,
    ).toBe(false);
    act(() => result.current.handleQuickAssign(id, arm));
    expect(updateEquipmentLocation).not.toHaveBeenCalled();
  });

  test('moving a component may reuse its own slots, never a neighbour’s', () => {
    const { store, render, updateEquipmentLocation } = fixture();
    const state = store.getState();
    const existing = state.addEquipment(laser);
    state.updateEquipmentLocation(existing, arm, [4]);
    const id = state.addEquipment({ ...laser, criticalSlots: 7 });
    const slots = [5, 6, 7, 8, 9, 10, 11];
    state.updateEquipmentLocation(id, arm, slots);
    const { result } = render();
    expect(
      result.current
        .getAvailableLocationsForEquipment(id)
        .find((option) => option.location === arm),
    ).toMatchObject({ canFit: true, availableSlots: 7 });
    act(() => result.current.handleQuickAssign(id, arm));
    expect(updateEquipmentLocation).toHaveBeenCalledWith(
      id,
      arm,
      slots,
      undefined,
      undefined,
    );
  });

  test('a mounted fixed Omni component has no quick assignment, even from an old selection', () => {
    const { store, render, updateEquipmentLocation } = fixture();
    const id = store.getState().addEquipment(laser);
    store.getState().updateEquipmentLocation(id, arm, [4]);
    const [item] = store.getState().equipment;
    store.setState({
      isOmni: true,
      equipment: [{ ...item, isOmniPodMounted: false }],
    });
    const { result, rerender } = render();
    const options = result.current.getAvailableLocationsForEquipment(id);
    expect(options).toHaveLength(8);
    expect(
      options.every(
        (option) =>
          !option.canFit && option.reason === 'Fixed OmniMech equipment',
      ),
    ).toBe(true);
    act(() => result.current.handleQuickAssign(id, MechLocation.RIGHT_ARM));
    expect(updateEquipmentLocation).not.toHaveBeenCalled();
    store.setState({ isOmni: false });
    rerender();
    act(() => result.current.handleQuickAssign(id, MechLocation.RIGHT_ARM));
    expect(updateEquipmentLocation).toHaveBeenCalledWith(
      id,
      MechLocation.RIGHT_ARM,
      [4],
      undefined,
      undefined,
    );
  });
});
