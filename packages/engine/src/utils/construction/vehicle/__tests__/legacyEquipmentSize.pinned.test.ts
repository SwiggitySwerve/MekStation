/**
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 legacy variable-size
 * equipment lookup and :SIZE: gating.
 *
 * Citations:
 * - loaders/BLKFile.java:272-278,371-376 (explicit :SIZE: parse, size==0 legacy fallback)
 * - loaders/MtfFile.java:210-228 (LEGACY_SIZE_PATTERN / extractLegacySize)
 * - equipment/Mounted.java:138,1091-1104 (default size 1.0, getSize/setSize)
 * - equipment/MiscType.java:7634-7642 (Ladder 20m..100m),
 *   8603-8629 (Cargo 0.5..11 tons, singular 1 and 8),
 *   8649-8655 (Liquid Storage 0.5 tons / 1 ton),
 *   8771-8791 (CommsGear, Communications Equipment 1..15 ton singular)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { createSupportRegistryMass } from '@/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  parseEquipmentSizeNumber,
  parseMountSourceSize,
} from '@/utils/equipment/equipmentSize';

import { computeVehicleCrewFigures } from '../crew';
import { computeVehicleMountedWeightFigures } from '../mountedWeight';
import { smallSupportClipWeight } from '../smallSupportWeapons';
import {
  computeSupportPayloadWeights,
  type SupportPayloadUnitInput,
} from '../supportPayload';
import { computeSupportVehicleWeight } from '../supportWeight';
import {
  applyVehicleDumperWeights,
  resolveVehicleVariableMass,
  type IVehicleDumperMount,
} from '../variableEquipmentMass';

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

const payloadUnit = (
  equipmentIds: readonly string[],
  tonnage = 50,
  location: string = VehicleLocation.BODY,
): SupportPayloadUnitInput => ({
  tonnage,
  engineType: 2, // I.C.E.
  equipment: equipmentIds.map((equipmentId) => ({
    equipmentId,
    name: equipmentId,
    location,
    isPintleTurretMounted: false,
    isSponsonMounted: false,
  })),
  metadata: { year: 3025 },
});

const supportBlkDoc = (
  equipment: readonly string[],
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument => ({
  blockVersion: 1,
  version: 'MAM0',
  unitType: 'SupportTank',
  mappedUnitType: UnitType.SUPPORT_VEHICLE,
  name: 'Legacy Cargo Hauler',
  model: 'Standard',
  year: 3025,
  type: 'IS Level 1',
  tonnage: 50,
  cruiseMP: 4,
  motionType: 'Wheeled',
  armor: [8, 6, 6, 4],
  equipmentByLocation: {
    'Body Equipment': [...equipment],
  },
  rawTags: {
    bar: '5',
  },
  ...overrides,
});

// MiscType.java:8608-8629: exact 22 Cargo lookup names (singular for 1 and 8).
const PINNED_CARGO_CASES: ReadonlyArray<readonly [string, number]> = [
  ['Cargo (0.5 tons)', 0.5],
  ['Cargo (1 ton)', 1],
  ['Cargo (1.5 tons)', 1.5],
  ['Cargo (2 tons)', 2],
  ['Cargo (2.5 tons)', 2.5],
  ['Cargo (3 tons)', 3],
  ['Cargo (3.5 tons)', 3.5],
  ['Cargo (4 tons)', 4],
  ['Cargo (4.5 tons)', 4.5],
  ['Cargo (5 tons)', 5],
  ['Cargo (5.5 tons)', 5.5],
  ['Cargo (6 tons)', 6],
  ['Cargo (6.5 tons)', 6.5],
  ['Cargo (7 tons)', 7],
  ['Cargo (7.5 tons)', 7.5],
  ['Cargo (8 ton)', 8],
  ['Cargo (8.5 tons)', 8.5],
  ['Cargo (9 tons)', 9],
  ['Cargo (9.5 tons)', 9.5],
  ['Cargo (10 tons)', 10],
  ['Cargo (10.5 tons)', 10.5],
  ['Cargo (11 tons)', 11],
];

// MiscType.java:8777-8791: exact 15 Communications Equipment lookup names (all singular "ton").
const PINNED_COMMS_CASES: ReadonlyArray<readonly [string, number]> = Array.from(
  { length: 15 },
  (_, i) => [`Communications Equipment (${i + 1} ton)`, i + 1] as const,
);

// MiscType.java:8654-8655: exact 2 Liquid Storage lookup names.
const PINNED_LIQUID_CASES: ReadonlyArray<readonly [string, number]> = [
  ['Liquid Storage (0.5 tons)', 0.5],
  ['Liquid Storage (1 ton)', 1],
];

// MiscType.java:7638-7642: exact 5 Ladder lookup names (0.1 t per 20 m).
const PINNED_LADDER_CASES: ReadonlyArray<readonly [string, number, number]> = [
  ['Ladder (20m)', 20, 0.1],
  ['Ladder (40m)', 40, 0.2],
  ['Ladder (60m)', 60, 0.3],
  ['Ladder (80m)', 80, 0.4],
  ['Ladder (100m)', 100, 0.5],
];

describe('pinned MegaMek legacy variable-size lookup names', () => {
  it.each(PINNED_CARGO_CASES)(
    'resolves %s in support payload as %s t (MiscType.java:8608-8629)',
    (token, expectedMass) => {
      expect(parseMountSourceSize(token)).toBe(expectedMass);
      expect(getEquipmentEntry(token)?.id).toBe('cargo-registry');
      const payload = computeSupportPayloadWeights(payloadUnit([token]), 2);
      expect(payload.unresolved).toEqual([]);
      expect(payload.miscEquipment).toBeCloseTo(expectedMass, 9);
    },
  );

  it.each(PINNED_COMMS_CASES)(
    'resolves %s in support payload as %s t (MiscType.java:8777-8791)',
    (token, expectedMass) => {
      expect(parseMountSourceSize(token)).toBe(expectedMass);
      const payload = computeSupportPayloadWeights(payloadUnit([token]), 2);
      expect(payload.unresolved).toEqual([]);
      expect(payload.miscEquipment).toBeCloseTo(expectedMass, 9);
    },
  );

  it.each(PINNED_LIQUID_CASES)(
    'resolves %s in support payload as %s t (MiscType.java:8654-8655)',
    (token, expectedMass) => {
      expect(parseMountSourceSize(token)).toBe(expectedMass);
      const payload = computeSupportPayloadWeights(payloadUnit([token]), 2);
      expect(payload.unresolved).toEqual([]);
      expect(payload.miscEquipment).toBeCloseTo(expectedMass, 9);
    },
  );

  it.each(PINNED_LADDER_CASES)(
    'resolves %s in support payload as size %s (%s t, MiscType.java:7638-7642)',
    (token, expectedSize, expectedMass) => {
      expect(parseMountSourceSize(token)).toBe(expectedSize);
      const payload = computeSupportPayloadWeights(payloadUnit([token]), 2);
      expect(payload.unresolved).toEqual([]);
      expect(payload.miscEquipment).toBeCloseTo(expectedMass, 9);
    },
  );

  it('supports case-insensitive lookup, :OMNI decorator, and BLKFile :SIZE: precedence', () => {
    expect(parseMountSourceSize('cargo (5 tons)')).toBe(5);
    expect(parseMountSourceSize('Cargo (5 tons):OMNI')).toBe(5);
    // BLKFile.java:371-376: explicit :SIZE:0 falls back to legacy size; non-zero wins.
    expect(parseMountSourceSize('Cargo (5 tons):SIZE:0')).toBe(5);
    expect(parseMountSourceSize('Cargo (5 tons):SIZE:7')).toBe(7);
    expect(parseMountSourceSize('Cargo:SIZE:0')).toBe(0);

    const omni = computeSupportPayloadWeights(
      payloadUnit(['Cargo (5 tons):OMNI']),
      2,
    );
    expect(omni.unresolved).toEqual([]);
    expect(omni.miscEquipment).toBe(5);

    const zeroFallback = computeSupportPayloadWeights(
      payloadUnit(['Cargo (5 tons):SIZE:0']),
      2,
    );
    expect(zeroFallback.unresolved).toEqual([]);
    expect(zeroFallback.miscEquipment).toBe(5);

    const explicitOverride = computeSupportPayloadWeights(
      payloadUnit(['Cargo (5 tons):SIZE:7']),
      2,
    );
    expect(explicitOverride.unresolved).toEqual([]);
    expect(explicitOverride.miscEquipment).toBe(7);
  });

  it('supports explicit :SIZE: for Cargo, Communications Equipment, and CommsGear', () => {
    const cases: ReadonlyArray<readonly [string, number]> = [
      ['Cargo:SIZE:80', 80],
      ['Cargo:SIZE:20.0', 20],
      ['Communications Equipment:SIZE:5', 5],
      ['Communications Equipment:OMNI:SIZE:7.0', 7],
      ['CommsGear:SIZE:5', 5],
      ['Liquid Storage:SIZE:10', 10],
      ['Ladder:SIZE:40', 0.2],
    ];
    for (const [token, expectedMass] of cases) {
      const payload = computeSupportPayloadWeights(
        payloadUnit([token], 150),
        2,
      );
      expect(payload.unresolved).toEqual([]);
      expect(payload.miscEquipment).toBeCloseTo(expectedMass, 9);
    }
  });

  it('preserves raw native name on support vehicle mount while charging Java legacy mass', () => {
    const handler = new SupportVehicleUnitHandler();
    const parsed = handler.parse(supportBlkDoc(['Cargo (5 tons)']));
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error('parse failed');

    const unit = parsed.data.unit;
    expect(unit.equipment[0].name).toBe('Cargo (5 tons)');
    expect(unit.equipment[0].equipmentId).toBe('Cargo (5 tons)');

    const measured = computeSupportVehicleWeight(
      unit,
      createSupportRegistryMass(unit.techBase),
    );
    expect(measured.unresolved).toEqual([]);
    expect(measured.miscEquipment).toBe(5);
    expect(Number.isFinite(unit.totalWeight)).toBe(true);
    expect(handler.validate(unit).isValid).toBe(true);
  });

  it('links dumpers to pinned legacy Cargo and cargo-registry mounts using Java size', () => {
    const payload = computeSupportPayloadWeights(
      payloadUnit(
        ['Cargo (10 tons)', 'Dumper (Rear)'],
        50,
        VehicleLocation.REAR,
      ),
      2,
    );
    expect(payload.unresolved).toEqual([]);
    // 10 t cargo + ceil_half(10 * 0.05) = 10.5 t
    expect(payload.miscEquipment).toBeCloseTo(10.5, 9);

    const mounts: IVehicleDumperMount<string>[] = [
      {
        id: 'cargo-registry',
        location: 'Rear',
        sourceId: 'Cargo (5 tons)',
        weight: 5,
      },
      {
        id: 'dumper-rear',
        location: 'Rear',
        sourceId: 'Dumper (Rear)',
        weight: null,
      },
    ];
    applyVehicleDumperWeights(mounts, { tonnage: 4, isSupportVehicle: true });
    // Small SV rounds up to nearest kg: 5 * 0.05 = 0.25 t (vs 0.05 t if size defaulted to 1).
    expect(mounts[1].weight).toBeCloseTo(0.25, 9);
  });

  it('handles cargo-registry directly in resolveVehicleVariableMass', () => {
    expect(
      resolveVehicleVariableMass(
        {
          id: 'cargo-registry',
          weight: 0,
          special: ['Java variable weight: 1.401298464324817e-45'],
        },
        'Cargo (5 tons)',
        { tonnage: 20, isSupportVehicle: true },
      ),
    ).toBe(5);
  });

  it('derives crew from pinned legacy Communications Equipment (5 ton) via shared size owner', () => {
    const comms = getEquipmentLookupService().getById(
      'communications-equipment',
    );
    expect(comms).toBeDefined();
    const crew = computeVehicleCrewFigures(
      {
        unitType: UnitType.VEHICLE,
        tonnage: 30,
        motionType: GroundMotionType.TRACKED,
        equipment: [
          {
            id: 'mount-0',
            equipmentId: 'communications-equipment',
            name: 'Communications Equipment (5 ton)',
            location: VehicleLocation.BODY,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
            sourceIdentity: {
              sourceId: 'Communications Equipment (5 ton)',
              resolvedId: 'communications-equipment',
            },
          },
        ],
        turret: null,
        secondaryTurret: null,
        isOmni: false,
      },
      (id) => (id === 'communications-equipment' ? comms : undefined),
    );
    // 30 t tank base crew = ceil(30 / 15) = 2; + 5 comms operators = 7.
    expect(crew.additionalNonGunner).toBe(5);
    expect(crew.requiredCrew).toBe(7);
  });
});

describe('strict rejection of non-pinned legacy (N tons) spellings', () => {
  it.each([
    'Cargo (80 tons)',
    'Cargo (12 tons)',
    'Cargo (11.5 tons)',
    'Cargo (0 tons)',
    'Cargo (1 tons)', // MiscType.java:8608 is singular "Cargo (1 ton)"
    'Cargo (8 tons)', // MiscType.java:8623 is singular "Cargo (8 ton)"
    'Communications Equipment (5 tons)', // MiscType.java:8781 is singular "5 ton"
    'Communications Equipment (16 ton)', // MiscType.java:8791 stops at 15 ton
    'Communications Equipment (0.5 ton)',
    'Liquid Storage (2 tons)', // MiscType.java:8654-8655 only 0.5 tons / 1 ton
    'Liquid Storage (0.5 ton)',
    'Ladder (40 m)', // MiscType.java:7639 has no space: "Ladder (40m)"
    'Ladder (120m)', // MiscType.java:7642 stops at 100m
    'MASH (3 tons)',
    'Lift Hoist (5 tons)',
  ])('keeps non-pinned %s unresolved without inferring size', (token) => {
    const payload = computeSupportPayloadWeights(payloadUnit([token], 150), 2);
    expect(payload.unresolved).toEqual([token]);
    expect(payload.miscEquipment).toBe(0);
  });
});

describe('untrusted :SIZE: gating and legacy diagnostics preservation', () => {
  const MALFORMED_OR_NEGATIVE_TOKENS = [
    'Cargo:SIZE:',
    'Cargo:SIZE:   ',
    'Cargo:SIZE:bad',
    'Cargo:SIZE:NaN',
    'Cargo:SIZE:Infinity',
    'Cargo:SIZE:-Infinity',
    'Cargo:SIZE:0x10',
    'Cargo:SIZE:0x1p0',
    'Cargo:SIZE:-1',
    'Cargo:SIZE:-0.5',
    'Cargo:SIZE:-0',
    'Cargo:SIZE:5 tons',
    'Cargo:SIZE:5:SIZE:6',
    'Cargo:SIZE:5:OMNI',
    ':SIZE:5',
    'Cargo (5 tons):SIZE:bad',
    'Cargo (5 tons):SIZE:-5',
    'Communications Equipment:SIZE:bad',
    'Communications Equipment:SIZE:-2',
  ] as const;

  it.each(MALFORMED_OR_NEGATIVE_TOKENS)(
    'returns NaN (never default 1 or negative) from parseMountSourceSize(%s)',
    (token) => {
      expect(parseMountSourceSize(token)).toBeNaN();
    },
  );

  it.each(MALFORMED_OR_NEGATIVE_TOKENS)(
    'fails closed in support payload for malformed/negative token %s',
    (token) => {
      const payload = computeSupportPayloadWeights(payloadUnit([token]), 2);
      expect(payload.unresolved).toEqual([token]);
      expect(payload.miscEquipment).toBe(0);
    },
  );

  it.each([
    'cargo',
    'cargo-registry',
    'liquid-storage',
    'communications-equipment',
    'ladder',
    'mash-equipment',
    'dronecarriercontrolsystem',
  ])(
    'returns NaN in resolveVehicleVariableMass for %s with malformed or negative :SIZE:',
    (id) => {
      for (const badToken of [
        `${id}:SIZE:bad`,
        `${id}:SIZE:`,
        `${id}:SIZE:-5`,
        `${id}:SIZE:NaN`,
        `${id}:SIZE:Infinity`,
        `${id}:SIZE:5:SIZE:6`,
      ]) {
        const mass = resolveVehicleVariableMass({ id, weight: 0 }, badToken, {
          tonnage: 20,
          isSupportVehicle: true,
        });
        expect(mass).toBeNaN();
      }
    },
  );

  it('rejects malformed/negative cargo size in applyVehicleDumperWeights and mountedWeight', () => {
    for (const badToken of ['Cargo:SIZE:bad', 'Cargo:SIZE:-5', 'Cargo:SIZE:']) {
      const mounts: IVehicleDumperMount<string>[] = [
        { id: 'cargo', location: 'Rear', sourceId: badToken, weight: null },
        {
          id: 'dumper-rear',
          location: 'Rear',
          sourceId: 'Dumper (Rear)',
          weight: null,
        },
      ];
      applyVehicleDumperWeights(mounts, {
        tonnage: 50,
        isSupportVehicle: true,
      });
      expect(mounts[1].weight).toBeNull();
    }

    const cargoItem = {
      id: 'cargo',
      name: 'Cargo',
      weight: 0,
      category: EquipmentCategory.MISC_EQUIPMENT,
      techBase: TechBase.INNER_SPHERE,
    } as IEquipmentItem;
    const mounted = computeVehicleMountedWeightFigures(
      {
        unitType: UnitType.SUPPORT_VEHICLE,
        tonnage: 20,
        equipment: [
          {
            id: 'mount-bad',
            equipmentId: 'cargo',
            name: 'Cargo:SIZE:-5',
            location: VehicleLocation.BODY,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
            sourceIdentity: { sourceId: 'Cargo:SIZE:-5', resolvedId: 'cargo' },
          },
        ],
        turret: null,
        secondaryTurret: null,
        isOmni: false,
      },
      (id) => (id === 'cargo' ? cargoItem : undefined),
    );
    expect(mounted.equipment).toBeNull();
    expect(mounted.unresolvedMountIds).toContain('mount-bad');
  });

  it('rejects negative/malformed :SIZE: in smallSupportClipWeight instead of returning 0', () => {
    expect(
      smallSupportClipWeight(
        'support-laser-registry',
        'Support Laser:SIZE:-2',
        2,
      ),
    ).toBeUndefined();
    expect(
      smallSupportClipWeight(
        'support-laser-registry',
        'Support Laser:SIZE:bad',
        2,
      ),
    ).toBeUndefined();
    expect(
      smallSupportClipWeight(
        'support-laser-registry',
        'Support Laser:SIZE:',
        2,
      ),
    ).toBeUndefined();
  });

  it('preserves existing valid :SIZE:, absent-size default 1, and parseEquipmentSizeNumber', () => {
    expect(parseMountSourceSize('LRT 10')).toBe(1);
    expect(parseMountSourceSize('mash-equipment')).toBe(1);
    expect(parseMountSourceSize('Cargo:SIZE:20.0')).toBe(20);
    expect(parseMountSourceSize('Support Laser:SIZE:2.0')).toBe(2);
    expect(parseMountSourceSize('Communications Equipment:OMNI:SIZE:7.0')).toBe(
      7,
    );
    expect(parseEquipmentSizeNumber('0')).toBe(0);
    expect(parseEquipmentSizeNumber('2.5D')).toBe(2.5);
    expect(parseEquipmentSizeNumber('1e1F')).toBe(10);
    expect(parseEquipmentSizeNumber('NaN')).toBeUndefined();
    expect(parseEquipmentSizeNumber('Infinity')).toBeUndefined();
    expect(parseEquipmentSizeNumber('0x1p0')).toBeUndefined();
    expect(parseEquipmentSizeNumber('bad')).toBeUndefined();
  });
});
