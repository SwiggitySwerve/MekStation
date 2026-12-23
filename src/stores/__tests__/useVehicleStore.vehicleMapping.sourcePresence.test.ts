/**
 * Roadmap 1.2 (preserve-design-and-campaign-unit-identity): a vehicle save
 * writes back the movement and armor facts its source stated. An explicit
 * zero stays zero, an absent fact stays absent, and the editor's own edits
 * are written as edited, through save, reopen and a second save and reopen.
 */
import * as fs from 'fs';
import * as path from 'path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  Definition,
  manticore,
  save,
  twice,
} from '@/services/units/unitLoaderService/__tests__/vehicleMapping.sourcePresence.test-helpers';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function edit(
  source: Definition,
  change: (store: ReturnType<typeof createVehicleStore>) => void,
): VehicleState {
  const store = createVehicleStore(mapToVehicleState(source));
  change(store);
  return store.getState();
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => {
  clearAllVehicleStores();
  localStorage.clear();
});

describe('stated jump MP', () => {
  it('keeps the stated value beside an edited cruise MP', () => {
    const source = manticore();
    source.movement = { ...source.movement, jumpMP: 2 };
    const state = edit(source, (store) => store.getState().setCruiseMP(5));
    for (const saved of twice(state))
      expect(saved.movement).toEqual({ cruiseMP: 5, flankMP: 8, jumpMP: 2 });
  });
});

describe('stated armor locations', () => {
  it('writes edited armor, including a stated location edited to zero', () => {
    const source = manticore();
    const state = edit(source, (store) => {
      store.getState().setLocationArmor(VehicleLocation.FRONT, 40);
      store.getState().setLocationArmor(VehicleLocation.REAR, 0);
    });
    for (const saved of twice(state))
      expect(saved.armor.byLocation).toEqual({
        ...source.armor.byLocation,
        FRONT: 40,
        REAR: 0,
      });
  });

  it('writes a second turret the editor installs, before it has armor', () => {
    const source = manticore();
    const state = edit(source, (store) =>
      store.getState().setHasSecondaryTurret(true),
    );
    for (const saved of twice(state))
      expect(saved.armor.byLocation).toEqual({
        ...source.armor.byLocation,
        TURRET_2: 0,
      });
  });

  it('writes the rotor of a design changed to a VTOL', () => {
    const source = manticore();
    const state = edit(source, (store) =>
      store.getState().setMotionType(GroundMotionType.VTOL),
    );
    expect(save(state).armor.byLocation).toHaveProperty('ROTOR', 0);
  });

  it('keeps stated facts through a browser draft restore', () => {
    const source = manticore();
    source.movement = { ...source.movement, jumpMP: 2 };
    const opened = edit(source, (store) => store.getState().markModified());
    const restored = hydrateOrCreateVehicle(opened.id, {
      name: 'Restored',
      tonnage: opened.tonnage,
      techBase: TechBase.INNER_SPHERE,
    }).getState();
    expect(restored.chassis).toBe(opened.chassis);
    const saved = save(restored);
    expect(saved.movement).toEqual({ cruiseMP: 4, flankMP: 6, jumpMP: 2 });
    expect(saved.armor.byLocation).toEqual(source.armor.byLocation);
  });
});
