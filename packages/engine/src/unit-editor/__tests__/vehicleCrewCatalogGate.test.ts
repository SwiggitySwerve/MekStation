import {
  isMountedEquipmentCatalogReady,
  resolveCatalogMountedEquipment,
} from '@/services/equipment/catalogMountedEquipment';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  resolveVehicleCrewEquipment,
  withDerivedVehicleCrew,
} from '@/unit-editor/vehicleCrewDerivation';

import scorpion from '../../../../../public/data/units/vehicles/Scorpion Light Tank.json';

// 4a-1 review rounds 2 and 3 (S1): crew and the status bar's weights share one
// gate, the full JSON catalog loaded. When every catalog read fails, the lookup
// initialises on its hardcoded fallback list and the registry reports failed;
// neither may make crew known while the weights are incomplete.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async () => {
    throw new Error('catalog unavailable');
  },
}));

// A Thumper is on the 25-item fallback list (the Scorpion's own weapons are not).
const thumperTank = () =>
  mapToVehicleState({
    ...scorpion,
    equipment: [{ id: 'thumper', location: 'FRONT' }],
  });

it('a lookup serving its fallback list leaves crew unknown while the registry is not ready', async () => {
  const lookup = getEquipmentLookupService();
  await lookup.initialize();
  // A failed load does not latch the lookup initialised (#3493); it still
  // serves the fallback list until a retry succeeds.
  expect(lookup.isInitialized()).toBe(false);
  expect(lookup.getDataSource()).toBe('fallback');
  expect(getEquipmentRegistry().isReady()).toBe(false);

  const state = thumperTank();
  const mount = state.equipment[0];
  // The fallback list does resolve the mount, so only the shared gate keeps it out.
  expect(lookup.getMountedById(mount.equipmentId, false)).toBeDefined();
  expect(resolveVehicleCrewEquipment(mount.equipmentId, false)).toBeUndefined();
  expect(withDerivedVehicleCrew({ ...state, crewSize: 2 }).crewSize).toBeNull();
});

it('a registry that finished a failed catalog load is not a ready catalog', async () => {
  expect(await getEquipmentRegistry().initialize()).toBe('failed');
  expect(getEquipmentRegistry().isReady()).toBe(false);
  expect(getEquipmentLookupService().getDataSource()).toBe('fallback');

  expect(isMountedEquipmentCatalogReady()).toBe(false);
  const state = thumperTank();
  const mount = state.equipment[0];
  // The status bar passes the hook's rendered readiness (the registry flag).
  expect(
    resolveCatalogMountedEquipment(mount.equipmentId, false, true),
  ).toBeUndefined();
  expect(resolveVehicleCrewEquipment(mount.equipmentId, false)).toBeUndefined();
  expect(withDerivedVehicleCrew({ ...state, crewSize: 2 }).crewSize).toBeNull();
});
