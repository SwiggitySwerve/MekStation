import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import blackHawk from '../../../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Black Hawk A.json';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const open = (unit: Parameters<typeof parseUnit>[0]) =>
  new UnitLoaderService().mapToUnitState(parseUnit(unit), true);

// The catalog file states no `isOmni`; its slots say "(OMNIPOD)".
it('opens a catalog OmniMech as an OmniMech whose pods can be removed', () => {
  const state = open(blackHawk);
  expect(state.isOmni).toBe(true);
  const pods = state.equipment.filter((mount) => mount.isOmniPodMounted);
  expect(pods.length).toBeGreaterThan(0);
  expect(pods.filter((mount) => !mount.isRemovable)).toEqual([]);
});

it('opens a design without pods as an ordinary BattleMech', () => {
  const state = open(atlas);
  expect(state.isOmni).toBe(false);
  expect(state.equipment.some((mount) => mount.isOmniPodMounted)).toBe(false);
});
