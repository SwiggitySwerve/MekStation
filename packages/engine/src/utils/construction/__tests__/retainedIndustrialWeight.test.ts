import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { Era } from '@/types/temporal/Era';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { RetainedEquipmentWeightInput } from '../retainedEquipmentWeight';

import { calculateEngineWeight } from '../engineCalculations';
import { JumpJetType } from '../movementCalculations';
import { getRetainedEquipmentWeightBreakdown } from '../retainedEquipmentWeight';
import { getRetainedIndustrialWeightBreakdown } from '../retainedIndustrialWeight';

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

/** Total tons the live breakdown charges for retained industrial equipment. */
const industrialWeight = (input: RetainedEquipmentWeightInput) => {
  const { miscEquipment, ammo } = getRetainedIndustrialWeightBreakdown(input);
  return miscEquipment + ammo;
};

// The missing mass of each installed group, excluding already editable mounts.
// MegaMek 48fcb2f64, TestEntity.java:1011–1032, MiscType.java:660–666,
// 690–695,724–730,833–840,1299–1307. Fixed items cited in retainedIndustrialWeight.RULES.md.
it.each([
  ['1-age-of-war/advanced/Lumberjack LM4-C', 3 + 20 + 2 * 0.5],
  ['2-star-league/advanced/Kiso K-3N-KR4 ConstructionMech', 2 * 10 + 3 + 2 * 3],
  ['2-star-league/advanced/MuckRaker GMMM-2 MiningMech', 2 * (11 + 1)],
  [
    '4-clan-invasion/advanced/Vampyr SC-V-1 SalvageMech',
    8 + 8 + 3 + 2 + 0.5 + 0.5,
  ],
  ['4-clan-invasion/experimental/St. Florian FLN-366 FireMech', 9 + 13],
  ['4-clan-invasion/standard/Shugosha LAW-QM1 Q-Mech', 2 + 2.5],
  ['5-civil-war/experimental/UrbanMech LAM UM-A07', 1],
  ['6-dark-age/advanced/Diomede D-M3D-3 ConstructionMech', 2 + 0.5 + 1 + 6 + 2],
  ['6-dark-age/advanced/Sokuryou SKU-181 SurveyMech', 0.5 + 1 + 2],
  ['6-dark-age/experimental/Chaffee BT1 Servicemech', 1.5 + 2 * 0.25],
  ['6-dark-age/experimental/Penetrator PTR-7D', 2 * 2.5],
  ['6-dark-age/experimental/Revenant UBM-2R7', 3.5 + 2 + 2 * 3],
] as const)(
  'charges only retained industrial systems on %s',
  (path, expected) => {
    const doc = JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', path + '.json'),
        'utf8',
      ),
    );
    const loader = new UnitLoaderService();
    const loaded = loader.mapToUnitState(parseUnit(doc), true);
    const saved = serializeCustomUnitState(loaded, {
      id: 'retained-industrial-weight',
      chassis: loaded.chassis,
      variant: loaded.model,
      era: Era.DARK_AGE,
    });
    const reopened = loader.mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );
    for (const state of [loaded, reopened]) {
      const input = {
        tonnage: state.tonnage,
        configuration: state.configuration,
        engineType: state.engineType,
        engineWeight: calculateEngineWeight(
          state.engineRating,
          state.engineType,
        ),
        techBase: state.techBase,
        equipment: state.equipment,
        criticalSlots: state.bvContext?.source.criticalSlots,
        sourceOnlySlots: state.bvContext?.sourceOnlySlots ?? [],
      };
      expect(industrialWeight(input)).toBe(expected);
      expect(industrialWeight({ ...input, sourceOnlySlots: [] })).toBe(0);
    }
  },
);

// MiscType.java:724-730 (48fcb2f64), on a 55-ton 'Mech.
it.each([
  ['droneoperatingsystem', 6],
  ['boobytrap', 5.5],
])('a placed %s keeps its weight after saving', (id, expected) => {
  const doc = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/1-age-of-war/standard/Shadow Hawk SHD-2H.json',
      ),
      'utf8',
    ),
  );
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(parseUnit(doc), true);
  const item = getEquipmentLookupService().getById(id);
  if (!item) throw new Error('Missing ' + id);
  const saved = serializeCustomUnitState(
    {
      ...state,
      equipment: [
        ...state.equipment,
        {
          ...createCalculatedEquipment(item, 'added', state),
          location: MechLocation.LEFT_TORSO,
          slots: [11],
        },
      ],
    },
    { id: 'x', chassis: 'A', variant: 'B', era: Era.DARK_AGE },
  );
  const reopened = loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  expect(
    reopened.equipment.find((mount) => mount.equipmentId === id)?.weight,
  ).toBe(expected);
});

const { LEFT_ARM, RIGHT_ARM } = MechLocation;
function cells(location: MechLocation, ...tokens: string[]) {
  return tokens.map((text, slot) => ({
    location,
    text,
    slot,
    kind: 'unclassified' as const,
  }));
}

function input(
  sourceOnlySlots: RetainedEquipmentWeightInput['sourceOnlySlots'],
  configuration = MechConfiguration.BIPED,
): RetainedEquipmentWeightInput {
  return {
    tonnage: 70,
    configuration,
    engineType: EngineType.STANDARD,
    engineWeight: 11,
    techBase: TechBase.INNER_SPHERE,
    criticalSlots: undefined,
    sourceOnlySlots,
    equipment: [],
  };
}

function weight(
  sourceOnlySlots: RetainedEquipmentWeightInput['sourceOnlySlots'],
  configuration = MechConfiguration.BIPED,
) {
  return industrialWeight(input(sourceOnlySlots, configuration));
}

it('keeps incomplete installations in separate locations apart', () => {
  expect(
    weight([
      ...cells(LEFT_ARM, 'Salvage Arm'),
      ...cells(RIGHT_ARM, 'Salvage Arm'),
    ]),
  ).toBe(0);
  expect(weight(cells(RIGHT_ARM, 'Salvage Arm', 'Salvage Arm'))).toBe(3);
});

it('packs three critical slots into two entries only on superheavies', () => {
  // MegaMek 48fcb2f64 Mek.java:3484-3492, MtfFile.java:1151-1166.
  const retained = input(
    cells(LEFT_ARM, 'Lift Hoist', 'Lift Hoist', 'Cargo:SIZE:3', 'Cargo:SIZE:3'),
  );
  expect(industrialWeight({ ...retained, tonnage: 100 })).toBe(0);
  expect(industrialWeight({ ...retained, tonnage: 105 })).toBe(6);
});

it('charges two complete fractional containers and leaves unknown sizes unresolved', () => {
  const crate = 'Cargo (OMNIPOD):SIZE:1.5';
  expect(
    weight(
      cells(
        LEFT_ARM,
        crate,
        crate,
        crate,
        crate,
        'Cargo:SIZE:bad',
        'Cargo:SIZE:-1',
      ),
    ),
  ).toBe(3);
  expect(
    weight(cells(LEFT_ARM, 'Liquid Storage (OMNIPOD):SIZE:0.5 (ARMORED)')),
  ).toBe(0.5);
});

it('charges one AES per limb using its chassis divisor', () => {
  const limb = cells(LEFT_ARM, 'ISAES', 'ISAES', 'ISAES');
  expect(weight(limb)).toBe(2);
  expect(weight(limb, MechConfiguration.QUAD)).toBe(1.5);
});

it('rounds the distributed ram plate and sealing separately, once per chassis', () => {
  const retained = input([
    ...cells(
      MechLocation.LEFT_TORSO,
      'Ram Plate',
      'Environmental Sealing (Mech)',
    ),
    ...cells(
      MechLocation.RIGHT_TORSO,
      'Ram Plate',
      'Environmental Sealing (Mech)',
    ),
    ...cells(
      MechLocation.CENTER_TORSO,
      'Ram Plate',
      'Environmental Sealing (Mech)',
    ),
  ]);
  expect(industrialWeight({ ...retained, tonnage: 55 })).toBe(6 + 5.5);
});

it('links a dumper to one cargo mount in the same location only', () => {
  const dumpers = cells(LEFT_ARM, 'Dumper (Rear)', 'Dumper (Rear)');
  expect(weight([...dumpers, ...cells(RIGHT_ARM, 'Cargo:SIZE:1.0')])).toBe(1);
  expect(
    weight(cells(LEFT_ARM, 'Dumper (Rear)', 'Dumper (Rear)', 'Cargo:SIZE:1.0')),
  ).toBe(1.5);
});

function liveMount(
  equipmentId: string,
  location: MechLocation,
  weight: number,
) {
  return {
    instanceId: 'existing',
    equipmentId,
    category: EquipmentCategory.MISC_EQUIPMENT,
    name: equipmentId,
    location,
    slots: [0],
    criticalSlots: 1,
    heat: 0,
    weight,
    techBase: TechBase.INNER_SPHERE,
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
}

function combinedWeight(retained: RetainedEquipmentWeightInput) {
  return (
    getEquipmentPayloadWeight(retained.equipment) +
    getRetainedEquipmentWeightBreakdown(retained, 0, JumpJetType.STANDARD)
      .retainedEquipmentWeight
  );
}

it.each([
  ['environmental-sealing-mech', 'Environmental Sealing (Mech)', 5.5],
  ['ram-plate', 'Ram Plate', 6],
] as const)(
  'counts a live %s once even when its other cells survive',
  (id, token, mass) => {
    const retained = {
      ...input([
        ...cells(MechLocation.LEFT_TORSO, token),
        ...cells(MechLocation.RIGHT_TORSO, token),
      ]),
      tonnage: 55,
    };
    const mount = liveMount(id, MechLocation.LEFT_TORSO, mass);
    expect(combinedWeight({ ...retained, equipment: [mount] })).toBe(mass);
    expect(
      combinedWeight({ ...retained, equipment: [{ ...mount, weight: 0 }] }),
    ).toBe(mass);
  },
);

it('counts a live AES once and preserves the opposite limb installation', () => {
  const retained = input([
    ...cells(LEFT_ARM, 'ISAES', 'ISAES', 'ISAES'),
    ...cells(RIGHT_ARM, 'CLAES', 'CLAES', 'CLAES'),
  ]);
  const mount = liveMount('aes', LEFT_ARM, 2);
  expect(combinedWeight({ ...retained, equipment: [mount] })).toBe(4);
  expect(
    combinedWeight({ ...retained, equipment: [{ ...mount, weight: 0 }] }),
  ).toBe(4);
});

it('charges a live replacement once and retains the neighboring installation', () => {
  const retained = input(cells(LEFT_ARM, 'MechSprayer', 'MechSprayer'));
  const equipment = [liveMount('sprayer-mech', LEFT_ARM, 0.5)];
  expect(
    getRetainedEquipmentWeightBreakdown(retained, 0, JumpJetType.STANDARD)
      .retainedEquipmentWeight,
  ).toBe(1);
  expect(
    getRetainedEquipmentWeightBreakdown(
      { ...retained, equipment },
      0,
      JumpJetType.STANDARD,
    ).retainedEquipmentWeight,
  ).toBe(0.5);
});
