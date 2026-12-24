/**
 * Equipment that MegaMek gives to both technologies (`TechBase.ALL`) in the
 * list a player sees while building a 'Mech of either side.
 */
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import { TechBase } from '@/types/enums/TechBase';

import { useEquipmentStore } from '../useEquipmentStore';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

beforeAll(async () => {
  getEquipmentLoader().clear();
  resetEquipmentLookupService();
  const lookup = getEquipmentLookupService();
  await lookup.initialize();
  const store = useEquipmentStore.getState();
  store.clearFilters();
  store.setEquipment(lookup.getAllEquipment());
});

function listed(techBase: TechBase): Set<string> {
  const store = useEquipmentStore.getState();
  store.setUnitContext(null, techBase, []);
  return new Set(store.getFilteredEquipment().map((item) => item.id));
}

it('offers shared equipment to both sides and keeps the rest apart', () => {
  const clan = listed(TechBase.CLAN);
  const innerSphere = listed(TechBase.INNER_SPHERE);
  expect(clan.has('machine-gun')).toBe(true);
  expect(innerSphere.has('machine-gun')).toBe(true);
  expect(clan.has('medium-laser')).toBe(false);
  expect(innerSphere.has('clan-er-medium-laser')).toBe(false);
});
