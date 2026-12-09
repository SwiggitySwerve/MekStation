/**
 * 4a-1 review round 2 (S1): crew and the status bar's weights share one
 * catalog-readiness gate, the equipment registry's full catalog load. A lookup
 * that initialised on its hardcoded fallback list (the JSON catalog failed) is
 * not that gate, so it must not make crew known while the weights are still
 * incomplete.
 */
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';

import scorpion from '../../../public/data/units/vehicles/Scorpion Light Tank.json';
import {
  resolveVehicleCrewEquipment,
  withDerivedVehicleCrew,
} from '../vehicleCrewDerivation';

// The JSON catalog cannot be read, so the lookup falls back to its built-in list.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async () => {
    throw new Error('catalog unavailable');
  },
}));

it('a lookup initialised on its fallback list leaves crew unknown while the registry is not ready', async () => {
  const lookup = getEquipmentLookupService();
  await lookup.initialize();
  expect(lookup.isInitialized()).toBe(true);
  expect(lookup.getDataSource()).toBe('fallback');
  expect(getEquipmentRegistry().isReady()).toBe(false);

  // A Thumper is on the 25-item fallback list (the Scorpion's own weapons are not).
  const state = mapToVehicleState({
    ...scorpion,
    equipment: [{ id: 'thumper', location: 'FRONT' }],
  });
  const mount = state.equipment[0];
  // The fallback list does resolve the mount, so only the shared gate keeps it out.
  expect(lookup.getMountedById(mount.equipmentId, false)).toBeDefined();
  expect(resolveVehicleCrewEquipment(mount.equipmentId, false)).toBeUndefined();
  expect(withDerivedVehicleCrew({ ...state, crewSize: 2 }).crewSize).toBeNull();
});
