import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';

import { getVehicleSourceIdentity } from '../equipmentMounts';
import { computeVehicleMountedWeightFigures } from '../mountedWeight';
import { resolveVehicleVariableMass } from '../variableEquipmentMass';
import { computeVehicleWeightBreakdown } from '../weightComposition';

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

// UL-16b at 48fcb2f6: compare native equipment terms independently of
// still-pending carrying space/reactive armor corrections in other PRs.
it.each([
  ['MASH Truck (Small)', 4.5],
  ['Fulcrum Heavy HoverTank (Hybrid)', 17],
  ['Fulcrum Heavy HoverTank X', 17],
  ['Fury Command Tank CX-17', 26.5],
])('%s uses the shared variable-mass owner', (name, equipment) => {
  const state = mapToVehicleState(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/vehicles', `${name}.json`),
        'utf8',
      ),
    ),
  );
  const weights = computeVehicleWeightBreakdown(state, (id) =>
    getEquipmentLookupService().getById(id),
  );
  expect(weights).toMatchObject({ equipment });
  // TestEntity.java:1995-2003 charges the retained 1 t transporter as well.
  if (name === 'MASH Truck (Small)')
    expect(weights).toMatchObject({ carryingSpace: 1, remaining: 0.5 });
});

it.each([
  ['INNER_SPHERE', 3],
  ['CLAN', 2],
  ['Clan', 2],
])('uses %s armored-motive mass', (techBase, weight) => {
  expect(
    resolveVehicleVariableMass(
      { id: 'armoredmotivesystem', weight: 0, techBase },
      'armoredmotivesystem',
      { tonnage: 20, isSupportVehicle: false },
    ),
  ).toBe(weight);
});

it('keeps source size only while the source/resolved identity pair still matches', () => {
  const sourceIdentity = {
    sourceId: 'mash-equipment:size:3',
    resolvedId: 'mash-equipment',
  };
  expect(
    getVehicleSourceIdentity({ equipmentId: 'mash-equipment', sourceIdentity }),
  ).toBe(sourceIdentity);
  expect(
    getVehicleSourceIdentity({ equipmentId: 'cargo', sourceIdentity }),
  ).toBeUndefined();
  expect(
    getVehicleSourceIdentity({ equipmentId: 'mash-equipment' }),
  ).toBeUndefined();
});

// MegaMek 48fcb2f6 MiscType.java:700-730,820-842; RoundWeight.java:58-68.
it.each([
  ['mash-equipment', 'mash-equipment:size:1.0', 15, 3.5],
  ['mash-equipment', 'mash-equipment:size:3.0', 15, 5.5],
  ['dronecarriercontrolsystem', 'dronecarriercontrolsystem:size:2', 20, 3],
  ['droneoperatingsystem', 'droneoperatingsystem', 20, 2.5],
  ['boobytrap', 'boobytrap', 22, 2.5],
  ['cargo', 'cargo:size:0.1', 2, 0.1],
  ['communications-equipment', 'communications-equipment:size:0.1', 20, 0.5],
])('resolves %s from its source size once', (id, source, tonnage, expected) => {
  expect(
    resolveVehicleVariableMass({ id, weight: 0 }, source, {
      tonnage,
      engineWeight: 2,
      isSupportVehicle: true,
    }),
  ).toBe(expected);
});

it('keeps small combat components at half tons and small support at kilograms', () => {
  const item = { id: 'cargo', weight: 0 };
  expect(
    resolveVehicleVariableMass(item, 'cargo:size:0.1', {
      tonnage: 2,
      isSupportVehicle: false,
    }),
  ).toBe(0.5);
  expect(
    resolveVehicleVariableMass(item, 'cargo:size:0.1', {
      tonnage: 2,
      isSupportVehicle: true,
    }),
  ).toBe(0.1);
});

it('owns the support fire-control mass rule after the weapon basis is known', () => {
  expect(
    resolveVehicleVariableMass(
      { id: 'basic-fire-control', weight: 0 },
      'basic-fire-control',
      { tonnage: 20, isSupportVehicle: true, weaponWeight: 11 },
    ),
  ).toBe(1);
  expect(
    resolveVehicleVariableMass(
      { id: 'advanced-fire-control', weight: 0 },
      'advanced-fire-control',
      { tonnage: 20, isSupportVehicle: true, weaponWeight: 11 },
    ),
  ).toBe(1.5);
});

it('withholds a converted variable-weight placeholder without a supported formula', () => {
  expect(
    resolveVehicleVariableMass(
      {
        id: 'unregistered-variable',
        special: ['Java variable weight: 1.401298464324817e-45'],
        weight: 0,
      },
      'unregistered-variable',
      { tonnage: 20, isSupportVehicle: true },
    ),
  ).toBeUndefined();
});

it('preserves fixed mass and reports an unsupported variable formula', () => {
  const context = { tonnage: 20, isSupportVehicle: true };
  expect(
    resolveVehicleVariableMass({ id: 'fixed', weight: 3 }, 'fixed', context),
  ).toBe(3);
  expect(
    resolveVehicleVariableMass(
      { id: 'unsupported', weight: 0, special: ['Variable weight'] },
      'unsupported',
      context,
    ),
  ).toBeUndefined();
});

it('uses the installed-engine owner for direct mounted supercharger figures', () => {
  const state = mapToVehicleState(
    JSON.parse(
      readFileSync(
        join(
          process.cwd(),
          'public/data/units/vehicles/SM5 Field Commander Prime.json',
        ),
        'utf8',
      ),
    ),
  );
  // UL-16b: 14 t weapons + 4 t ammunition + 1 t supercharger; Clan CASE is zero.
  // MiscType.java:532-539 at 48fcb2f64 uses the installed engine as its basis.
  expect(
    computeVehicleMountedWeightFigures(state, (id, isAmmo) =>
      getEquipmentLookupService().getMountedById(id, isAmmo === true),
    ).equipment,
  ).toBe(19);
});

// MegaMek 48fcb2f64: MiscType.java:518-539; RoundWeight.java:56-68,92-96,119-121.
describe('small support vehicle supercharger and VTOL jet booster kilogram ceiling', () => {
  const superchargerItem = {
    id: 'supercharger',
    variableEquipmentId: 'supercharger',
    weight: 0,
    special: ['Variable weight'],
  };
  const jetBoosterItem = {
    id: 'vtoljetbooster',
    weight: 0,
    special: ['Variable weight'],
  };

  it.each([
    ['supercharger', superchargerItem, 'Supercharger'],
    ['vtoljetbooster', jetBoosterItem, 'isvtoljetbooster'],
  ] as const)(
    '%s maps 50 kg engine to 5 kg with exact 1-gram-above, 1-gram-below, and sub-gram controls',
    (_label, item, sourceId) => {
      const evalSmallSv = (engineWeight: number) =>
        resolveVehicleVariableMass(item, sourceId, {
          tonnage: 4,
          engineWeight,
          isSupportVehicle: true,
        });

      // Exact 50 kg engine -> 5 kg (raw 0.05 * 0.1 = 0.005000000000000001).
      expect(evalSmallSv(0.05)).toBe(0.005);
      // 1 gram above 5 kg output (50.01 kg engine -> 5.001 kg = 5,001 g -> 6 kg).
      expect(evalSmallSv(0.05001)).toBe(0.006);
      // 1 gram below 5 kg output (49.99 kg engine -> 4.999 kg = 4,999 g -> 5 kg).
      expect(evalSmallSv(0.04999)).toBe(0.005);
      // Adjacent 4 kg boundary and +1 g above 4 kg (40 kg -> 4 kg; 40.01 kg -> 5 kg).
      expect(evalSmallSv(0.04)).toBe(0.004);
      expect(evalSmallSv(0.04001)).toBe(0.005);
      // Sub-gram engine deltas per RoundWeight.truncate (Math.round(w * 1e6)):
      // +1 g engine -> +0.1 g output (5,000.1 g -> 5,000 g -> 5 kg),
      // -1 g engine -> -0.1 g output (4,999.9 g -> 5,000 g -> 5 kg),
      // +5 g engine -> +0.5 g output (5,000.5 g -> 5,001 g -> 6 kg).
      expect(evalSmallSv(0.050001)).toBe(0.005);
      expect(evalSmallSv(0.049999)).toBe(0.005);
      expect(evalSmallSv(0.050005)).toBe(0.006);
    },
  );

  it('matches exact RoundWeight.NEXT_KG across the full 0..4999 kg small support engine domain', () => {
    const overshoots: Array<{
      id: string;
      kg: number;
      actual: number | undefined;
      expected: number;
    }> = [];
    for (let kg = 0; kg <= 4999; kg++) {
      const engineWeight = kg / 1000;
      const expected = Math.ceil(kg / 10) / 1000;
      for (const [item, sourceId] of [
        [superchargerItem, 'Supercharger'],
        [jetBoosterItem, 'isvtoljetbooster'],
      ] as const) {
        const actual = resolveVehicleVariableMass(item, sourceId, {
          tonnage: 4.999,
          engineWeight,
          isSupportVehicle: true,
        });
        if (actual !== expected) {
          overshoots.push({ id: item.id, kg, actual, expected });
        }
      }
    }
    expect(overshoots).toEqual([]);
  });

  it('keeps half-ton RoundWeight.STANDARD with gram truncation for combat and >= 5 t support vehicles', () => {
    // Small combat vehicle (< 5 t) still uses ton-standard (half-ton ceiling).
    expect(
      resolveVehicleVariableMass(superchargerItem, 'Supercharger', {
        tonnage: 4,
        engineWeight: 0.05,
        isSupportVehicle: false,
      }),
    ).toBe(0.5);
    // 5 t support vehicle is medium support (ton-standard, half-ton ceiling).
    expect(
      resolveVehicleVariableMass(superchargerItem, 'Supercharger', {
        tonnage: 5,
        engineWeight: 0.05,
        isSupportVehicle: true,
      }),
    ).toBe(0.5);
    // Exact half-ton boundary with binary64 noise vs +1 g above boundary.
    expect(
      resolveVehicleVariableMass(superchargerItem, 'Supercharger', {
        tonnage: 20,
        engineWeight: 5 + 1e-15,
        isSupportVehicle: true,
      }),
    ).toBe(0.5);
    expect(
      resolveVehicleVariableMass(superchargerItem, 'Supercharger', {
        tonnage: 20,
        engineWeight: 5.00001,
        isSupportVehicle: true,
      }),
    ).toBe(1);
    expect(
      resolveVehicleVariableMass(superchargerItem, 'Supercharger', {
        tonnage: 20,
        engineWeight: 4.99999,
        isSupportVehicle: true,
      }),
    ).toBe(0.5);
  });
});
