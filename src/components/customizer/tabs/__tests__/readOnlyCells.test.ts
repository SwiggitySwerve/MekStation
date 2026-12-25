/**
 * Placing one item by hand on an official unit with cells the editor only
 * reads: the grid shows them as taken and nothing can go on them, so the design
 * still saves.
 */
import fs from 'node:fs';
import path from 'node:path';

import { buildLocationSlots } from '@/components/customizer/tabs/CriticalSlotsTab.slotBuilders';
import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  loader,
  save,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotMarkerResidual.test-helpers';
import { previewCatalogEquipmentPlacement } from '@/stores/unit/catalogEquipmentPlacement';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction';
import { PlacementBlock } from '@/utils/construction/slotOperations/placementOptions';

import {
  buildAssignableSlots,
  handleEquipmentDropAction,
  handleSlotClickAction,
} from '../CriticalSlotsTab.slotActions';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  clearAllStores();
  localStorage.clear();
});

const LASER = 'small-laser';
const laser = () => getEquipmentLookupService().getById(LASER)!;

/** An official unit with an unplaced small laser, and what its tab works with. */
function withLaser(id: string) {
  const unit = getNodeCanonicalUnitService().getByIdSync(id, {
    family: 'battlemechs',
    strict: true,
  });
  const store = createUnitStore(loader.mapToUnitState(unit as never, false));
  const kept = keptSourceCells(store.getState());
  const instanceId = store.getState().addEquipment(laser());
  const mount = () =>
    store.getState().equipment.find((item) => item.instanceId === instanceId)!;
  const grid = (location: MechLocation) => {
    const state = store.getState();
    return buildLocationSlots(
      location,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.equipment,
      state.armActuators,
      state.cockpitType,
      state.configuration,
      keptSourceCells(state),
    );
  };
  const getLocationData = (location: MechLocation) => ({
    location,
    slots: grid(location),
    entries: [],
    isSuperheavy: false,
  });
  const args = () => ({
    readOnly: false,
    getLocationData,
    updateEquipmentLocation: store.getState().updateEquipmentLocation,
  });
  const assignable = (location: MechLocation) =>
    buildAssignableSlots({ ...args(), selectedEquipment: mount(), location });
  return {
    store,
    kept,
    mount,
    grid,
    assignable,
    drop: (location: MechLocation, slotIndex: number) =>
      handleEquipmentDropAction({
        ...args(),
        equipment: store.getState().equipment,
        equipmentId: instanceId,
        location,
        slotIndex,
      }),
    click: (location: MechLocation, slotIndex: number) =>
      handleSlotClickAction({
        ...args(),
        selectedEquipment: mount(),
        getAssignableSlots: assignable,
        location,
        slotIndex,
      }),
  };
}

describe.each(['peacekeeper-pkp-2k', 'beowulf-beo-12'])('%s', (id) => {
  it('shows the read-only cells as taken, with the name in the file', () => {
    const { kept, grid } = withLaser(id);
    expect(kept.length).toBeGreaterThan(0);
    for (const { location, slot, text } of kept)
      expect(grid(location)[slot]).toEqual({
        index: slot,
        type: 'system',
        name: text,
      });
  });

  it('lets no click, drop or direct order cover one', () => {
    const { store, kept, mount, assignable, drop, click } = withLaser(id);
    for (const { location, slot } of kept) {
      expect(assignable(location)).not.toContain(slot);
      click(location, slot);
      drop(location, slot);
      store
        .getState()
        .updateEquipmentLocation(mount().instanceId, location, [slot]);
      store
        .getState()
        .bulkUpdateEquipmentLocations([
          { instanceId: mount().instanceId, location, slots: [slot] },
        ]);
      expect(mount().slots).toBeUndefined();
    }
  });

  it('saves with the laser in any slot the grid offers', () => {
    const { mount, assignable, drop, store } = withLaser(id);
    let placed = 0;
    for (const location of Object.values(MechLocation))
      for (const slot of assignable(location)) {
        drop(location, slot);
        expect(mount().slots).toEqual([slot]);
        expect(() => save(store.getState())).not.toThrow();
        store.getState().clearEquipmentLocation(mount().instanceId);
        placed += 1;
      }
    expect(placed).toBeGreaterThan(0);
  });
});

it('says at once that a location with only read-only cells left has no space', () => {
  const { store, kept, grid } = withLaser('peacekeeper-pkp-2k');
  const { location } = kept[0];
  for (const { index } of grid(location).filter(({ type }) => type === 'empty'))
    store
      .getState()
      .updateEquipmentLocation(
        store.getState().addEquipment(laser()),
        location,
        [index],
      );
  const option = previewCatalogEquipmentPlacement(
    laser(),
    store.getState(),
  ).locations.find((candidate) => candidate.location === location);
  expect(option).toMatchObject({
    canFit: false,
    availableSlots: 0,
    reason: PlacementBlock.NoSpace,
  });
  expect(store.getState().addEquipmentAtLocation(laser(), location)).toEqual({
    success: false,
    error: PlacementBlock.NoSpace,
  });
});
