/** Small support vehicle masses. Pinned MegaMek 48fcb2f64. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import { computeVehicleMountedWeightFigures } from '../mountedWeight';
import { smallSupportClipWeight } from '../smallSupportWeapons';
import { computeSupportPayloadWeights } from '../supportPayload';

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
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

// TestSupportVehicle.java:980-987: every infantry weapon charges its extra
// clips at its own ammoWeight, rounded up to the kilogram.
it.each([
  // InfantrySupportSRMLightWeapon: 9 kg a clip.
  ['infantrysrmlight-registry', 'InfantrySRMLight:SIZE:3', 0.018],
  // InfantrySupportHeavyFlamerWeapon: 2.9 kg a clip.
  ['flamer-heavy-registry', 'Flamer (Heavy):SIZE:2', 0.003],
  // A blade has no ammoWeight.
  ['blade-vibro-blade-registry', 'Blade (Vibro-Blade):SIZE:3', 0],
])('weighs the extra clips of %s', (id, sourceId, tons) => {
  expect(smallSupportClipWeight(id, sourceId, 0.75)).toBe(tons);
});

const mount = (equipmentId: string, location: VehicleLocation) => ({
  id: location,
  equipmentId,
  name: equipmentId,
  location,
  isRearMounted: false,
  isTurretMounted: true,
  isPintleTurretMounted: false,
  isSponsonMounted: false,
});
// A 72 kg support laser in each turret.
const equipment = [
  mount('support-laser-registry', VehicleLocation.TURRET),
  mount('support-laser-registry', VehicleLocation.TURRET_2),
];

// TestTank.java:210-226 (getTankWeightDualTurret, used by
// TestSupportVehicle.java:845-847): the second turret rounds up to the half ton
// even under 5 t, where the first (TestTank.java:198-204) rounds to the kilogram.
it('weighs a small support vehicle’s second turret in half tons on load', () => {
  const payload = computeSupportPayloadWeights(
    {
      tonnage: 4,
      engineType: 1,
      equipment,
      metadata: { year: 3025 },
    },
    0.1,
  );
  expect(payload.unresolved).toEqual([]);
  expect(payload.misc).toBeCloseTo(0.008 + 0.5, 9);
});

it('weighs it the same in the editor', () => {
  const turret = { type: TurretType.SINGLE, rotationArc: 360 };
  const figures = computeVehicleMountedWeightFigures(
    {
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 4,
      equipment,
      turret,
      secondaryTurret: turret,
      isOmni: false,
    },
    (id, isAmmo) =>
      getEquipmentLookupService().getMountedById(id, isAmmo === true),
  );
  expect(figures.turret).toBeCloseTo(0.008, 9);
  expect(figures.secondaryTurret).toBe(0.5);
});
