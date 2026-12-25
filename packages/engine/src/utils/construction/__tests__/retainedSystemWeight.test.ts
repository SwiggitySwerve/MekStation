import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { RetainedEquipmentWeightInput } from '../retainedEquipmentWeight';

import { getRetainedSystemWeightBreakdown } from '../retainedSystemWeight';

/** All retained system mass of one input. */
const systemWeight = (input: RetainedEquipmentWeightInput): number =>
  Object.values(getRetainedSystemWeightBreakdown(input)).reduce(
    (total, part) => total + part,
    0,
  );

const laser = {
  instanceId: 'a',
  equipmentId: 'large-laser',
  name: 'Large Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  weight: 5,
  criticalSlots: 2,
  techBase: TechBase.INNER_SPHERE,
  heat: 8,
  location: L.LEFT_TORSO,
  slots: [0, 1],
  isRearMounted: false,
  isOmniPodMounted: false,
  isRemovable: true,
};
const input: RetainedEquipmentWeightInput = {
  tonnage: 50,
  engineWeight: 10,
  engineType: EngineType.STANDARD,
  techBase: TechBase.INNER_SPHERE,
  configuration: MechConfiguration.BIPED,
  originalEquipment: [laser],
  equipment: [laser],
  sourceOnlySlots: [],
  criticalSlots: {},
};

// MegaMek 48fcb2f64 TestMek.java:816–833, MiscType.java:544–562.
it('charges an armored cockpit once, other armored cells individually and a turret per installation', () => {
  const original: RetainedEquipmentWeightInput = {
    ...input,
    criticalSlots: {
      HEAD: ['Cockpit (ARMORED)', 'Cockpit (ARMORED)', 'Sensors (ARMORED)'],
      LEFT_TORSO: [
        'Large Laser (T) (ARMORED)',
        'Large Laser (T) (ARMORED)',
        'ISShoulderTurret',
      ],
    },
    sourceOnlySlots: [
      {
        location: L.LEFT_TORSO,
        slot: 2,
        text: 'ISShoulderTurret',
        kind: 'unclassified',
      },
    ],
  };
  expect(systemWeight(original)).toBe(3);
  expect(
    systemWeight({
      ...input,
      criticalSlots: { LEFT_TORSO: ['Large Laser (T)', 'Large Laser (T)'] },
    }),
  ).toBe(0);
  const headLaser = { ...laser, location: L.HEAD };
  expect(
    systemWeight({
      ...input,
      equipment: [headLaser],
      originalEquipment: [headLaser],
      criticalSlots: {
        CENTER_TORSO: ['ISHeadTurret'],
        HEAD: ['Large Laser (T)', 'Large Laser (T)'],
      },
    }),
  ).toBe(0.5);
  expect(systemWeight({ ...original, equipment: [] })).toBe(1.5);
  expect(
    systemWeight({
      ...original,
      equipment: [{ ...laser, location: L.RIGHT_TORSO }],
    }),
  ).toBe(1.5);
  expect(
    systemWeight({
      ...original,
      equipment: [{ ...laser, equipmentId: 'ppc' }],
    }),
  ).toBe(1.5);
});

// TestMek.java:204–222. Sum the eligible weapon mass before rounding.
it.each([
  [EngineType.ICE, 1],
  [EngineType.FUEL_CELL, 1],
  [EngineType.FISSION, 0],
  [EngineType.STANDARD, 0],
] as const)('charges the amplifier for %s', (engineType, expected) => {
  const equipment = [
    laser,
    { ...laser, weight: 1, equipmentId: 'medium-laser' },
    { ...laser, equipmentId: 'vehicle-flamer' },
  ];
  expect(systemWeight({ ...input, equipment, engineType })).toBe(expected);
});
