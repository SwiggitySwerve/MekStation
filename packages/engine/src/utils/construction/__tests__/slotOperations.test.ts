import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import {
  MechLocation,
  LOCATION_SLOT_COUNTS,
} from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  BIPED_LOCATIONS,
  MechConfiguration,
  QUAD_LOCATIONS,
} from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  compactEquipmentSlots,
  fillUnhittableSlots,
  getAvailableSlotIndices,
  getFixedSlotIndices,
  getUnallocatedUnhittables,
  isUnhittableEquipment,
  sortEquipmentBySize,
} from '@/utils/construction/slotOperations';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';

const createEquipment = (
  overrides: Partial<IMountedEquipmentInstance>,
): IMountedEquipmentInstance => ({
  instanceId: 'equipment-0',
  equipmentId: 'equipment-0',
  name: 'Equipment',
  category: EquipmentCategory.STRUCTURAL,
  weight: 0,
  criticalSlots: 1,
  heat: 0,
  techBase: TechBase.INNER_SPHERE,
  location: undefined,
  slots: undefined,
  isRearMounted: false,
  isRemovable: false,
  isOmniPodMounted: false,
  ...overrides,
});

const createUnhittable = (
  index: number,
  name: string = InternalStructureType.ENDO_STEEL_IS,
): IMountedEquipmentInstance =>
  createEquipment({
    instanceId: `unhittable-${index}`,
    equipmentId: `endo-${index}`,
    name,
    category: EquipmentCategory.STRUCTURAL,
    isRemovable: false,
  });

const capacityForLocation = (
  location: MechLocation,
  engineType: EngineType = EngineType.STANDARD,
  gyroType: GyroType = GyroType.STANDARD,
): number =>
  LOCATION_SLOT_COUNTS[location] -
  getFixedSlotIndices(location, engineType, 250, gyroType).size;

describe('slotOperations', () => {
  describe('getFixedSlotIndices()', () => {
    it('should return fixed slots for head', () => {
      const fixed = getFixedSlotIndices(
        MechLocation.HEAD,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      // Head has 5 fixed slots (0, 1, 2, 4, 5), only slot 3 is assignable
      expect(fixed.size).toBe(5);
      expect(fixed.has(0)).toBe(true);
      expect(fixed.has(1)).toBe(true);
      expect(fixed.has(2)).toBe(true);
      expect(fixed.has(4)).toBe(true);
      expect(fixed.has(5)).toBe(true);
      expect(fixed.has(3)).toBe(false);
    });

    it('should reserve side torso engine slots for XL engines', () => {
      const fixedLeft = getFixedSlotIndices(
        MechLocation.LEFT_TORSO,
        EngineType.XL_IS,
        250,
        GyroType.STANDARD,
      );
      const fixedRight = getFixedSlotIndices(
        MechLocation.RIGHT_TORSO,
        EngineType.XL_IS,
        250,
        GyroType.STANDARD,
      );

      expect(Array.from(fixedLeft)).toEqual([0, 1, 2]);
      expect(Array.from(fixedRight)).toEqual([0, 1, 2]);
    });

    it('should place compact engine slots before XL gyro slots in center torso', () => {
      const fixed = getFixedSlotIndices(
        MechLocation.CENTER_TORSO,
        EngineType.COMPACT,
        250,
        GyroType.XL,
      );
      const expectedSlots = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]); // 3 engine + 6 gyro

      expect(fixed.size).toBe(expectedSlots.size);
      expectedSlots.forEach((slot) => expect(fixed.has(slot)).toBe(true));
      expect(fixed.has(9)).toBe(false);
    });

    // MegaMek 48fcb2f64 Engine.java:609-645: center torso cells of a large
    // engine around a standard, compact and superheavy gyro.
    it.each([
      ['standard gyro', GyroType.STANDARD, [0, 1, 2, 7, 8, 9, 10, 11]],
      ['compact gyro', GyroType.COMPACT, [0, 1, 2, 5, 6, 7, 8, 9]],
      ['superheavy gyro', GyroType.SUPERHEAVY, [0, 1, 2, 5]],
    ])('places a large engine around a %s', (_name, gyroType, cells) => {
      const engine = [
        ...getFixedSlotNames(
          MechLocation.CENTER_TORSO,
          EngineType.STANDARD,
          450,
          gyroType,
        ),
      ]
        .filter(([, name]) => name === 'Engine')
        .map(([index]) => index)
        .sort((a, b) => a - b);
      expect(engine).toEqual(cells);
    });

    // MegaMek 48fcb2f64: LandAirMek.java:202 sets HD:3 Avionics in the LAM
    // constructor; Mek.java:5701 addSmallCockpit then asks for HD:3 Sensors,
    // and Entity.java:6213-6220 addCritical moves it to the first free slot.
    it('places a LAM small cockpit second Sensors at HD:4, after the LAM avionics at HD:3', () => {
      const head = (configuration?: MechConfiguration) =>
        Object.fromEntries(
          getFixedSlotNames(
            MechLocation.HEAD,
            EngineType.STANDARD,
            250,
            GyroType.STANDARD,
            undefined,
            CockpitType.SMALL,
            configuration,
          ),
        );

      expect(head(MechConfiguration.LAM)).toEqual({
        0: 'Life Support',
        1: 'Sensors',
        2: 'Small Cockpit',
        4: 'Sensors',
      });
      expect(head(MechConfiguration.BIPED)).toEqual({
        0: 'Life Support',
        1: 'Sensors',
        2: 'Small Cockpit',
        3: 'Sensors',
      });
      // A standard cockpit never asks for HD:3, so a LAM keeps it unchanged.
      expect(
        getFixedSlotNames(
          MechLocation.HEAD,
          EngineType.STANDARD,
          250,
          GyroType.STANDARD,
          undefined,
          CockpitType.STANDARD,
          MechConfiguration.LAM,
        ),
      ).toEqual(
        getFixedSlotNames(
          MechLocation.HEAD,
          EngineType.STANDARD,
          250,
          GyroType.STANDARD,
          undefined,
          CockpitType.STANDARD,
        ),
      );
    });

    // MegaMek 48fcb2f64 Entity.java:6173-6182: addCritical searches only the
    // location's slots and drops the cell when the location is full.
    it.each([
      CockpitType.COMMAND_CONSOLE,
      CockpitType.INTERFACE,
      CockpitType.DUAL,
      CockpitType.QUADVEE,
      CockpitType.SUPER_HEAVY_COMMAND_CONSOLE,
    ])(
      'drops a displaced LAM head cell when the head is full (%s)',
      (cockpit) => {
        const head = getFixedSlotNames(
          MechLocation.HEAD,
          EngineType.STANDARD,
          250,
          GyroType.STANDARD,
          undefined,
          cockpit,
          MechConfiguration.LAM,
        );
        expect([...head.keys()].sort()).toEqual([0, 1, 2, 4, 5]);
      },
    );

    it('should return fixed slots for arms and legs (actuators)', () => {
      const armFixed = getFixedSlotIndices(
        MechLocation.LEFT_ARM,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );
      const legFixed = getFixedSlotIndices(
        MechLocation.LEFT_LEG,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      expect(armFixed.size).toBe(4);
      expect(legFixed.size).toBe(4);
      [0, 1, 2, 3].forEach((slot) => {
        expect(armFixed.has(slot)).toBe(true);
        expect(legFixed.has(slot)).toBe(true);
      });
      expect(armFixed.has(4)).toBe(false);
      expect(legFixed.has(4)).toBe(false);
    });
  });

  describe('getAvailableSlotIndices()', () => {
    it('should expose only the single head slot when empty', () => {
      const available = getAvailableSlotIndices(
        MechLocation.HEAD,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
        [],
      );

      expect(available).toEqual([3]);
    });

    it('should exclude fixed and already used slots in side torso', () => {
      const equipment = [
        createEquipment({
          instanceId: 'lt-equipped',
          equipmentId: 'lt-equipped',
          name: 'Filler',
          category: EquipmentCategory.MISC_EQUIPMENT,
          location: MechLocation.LEFT_TORSO,
          slots: [3],
        }),
      ];

      const available = getAvailableSlotIndices(
        MechLocation.LEFT_TORSO,
        EngineType.XL_IS,
        250,
        GyroType.STANDARD,
        equipment,
      );

      expect(available.includes(0)).toBe(false);
      expect(available.includes(1)).toBe(false);
      expect(available.includes(2)).toBe(false);
      expect(available.includes(3)).toBe(false);
      expect(available[0]).toBe(4);
      expect(available[available.length - 1]).toBe(11);
      expect(available).toHaveLength(8);
    });
  });

  describe('isUnhittableEquipment()', () => {
    it('should detect Endo Steel and Ferro-Fibrous equipment and ignore standard armor', () => {
      const endoSteel = createEquipment({
        instanceId: 'endo',
        equipmentId: 'endo-steel',
        name: InternalStructureType.ENDO_STEEL_IS,
      });
      const ferro = createEquipment({
        instanceId: 'ferro',
        equipmentId: 'ferro',
        name: ArmorTypeEnum.FERRO_FIBROUS_IS,
      });
      const standardArmor = createEquipment({
        instanceId: 'standard-armor',
        equipmentId: 'standard-armor',
        name: 'Standard Armor',
      });

      expect(isUnhittableEquipment(endoSteel)).toBe(true);
      expect(isUnhittableEquipment(ferro)).toBe(true);
      expect(isUnhittableEquipment(standardArmor)).toBe(false);
    });
  });

  describe('getUnallocatedUnhittables()', () => {
    it('should return only unallocated unhittable equipment', () => {
      const unallocatedEndo = createUnhittable(1);
      const allocatedEndo = createEquipment({
        ...createUnhittable(2),
        instanceId: 'allocated-endo',
        equipmentId: 'allocated-endo',
        location: MechLocation.LEFT_TORSO,
        slots: [0],
      });
      const weapon = createEquipment({
        instanceId: 'weapon',
        equipmentId: 'medium-laser',
        name: 'Medium Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      });

      const result = getUnallocatedUnhittables([
        unallocatedEndo,
        allocatedEndo,
        weapon,
      ]);

      expect(result).toHaveLength(1);
      expect(result[0].instanceId).toBe(unallocatedEndo.instanceId);
    });
  });

  describe('fillUnhittableSlots()', () => {
    it('should distribute unallocated unhittables and skip already placed ones', () => {
      const placedUnhittable = createEquipment({
        instanceId: 'placed-endo',
        equipmentId: 'endo-placed',
        name: InternalStructureType.ENDO_STEEL_IS,
        category: EquipmentCategory.STRUCTURAL,
        location: MechLocation.LEFT_TORSO,
        slots: [0],
        isRemovable: false,
      });
      const unhittables = [
        createUnhittable(0),
        createUnhittable(1),
        createUnhittable(2),
      ];
      const other = createEquipment({
        instanceId: 'weapon',
        equipmentId: 'medium-laser',
        name: 'Medium Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      });

      const result = fillUnhittableSlots(
        [placedUnhittable, ...unhittables, other],
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      expect(result.unassigned).toHaveLength(0);
      expect(result.assignments.map((a) => a.instanceId)).not.toContain(
        placedUnhittable.instanceId,
      );
      expect(result.assignments.map((a) => a.instanceId)).not.toContain(
        other.instanceId,
      );
      expect(result.assignments.map((a) => a.location)).toEqual([
        MechLocation.LEFT_TORSO,
        MechLocation.RIGHT_TORSO,
        MechLocation.LEFT_TORSO,
      ]);
      expect(result.assignments[0].slots[0]).not.toBe(0);
    });

    it('should fill locations in priority order and report overflow', () => {
      const unhittables = Array.from({ length: 50 }, (_, index) =>
        createUnhittable(index),
      );

      const result = fillUnhittableSlots(
        unhittables,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      // Only check biped locations since fillUnhittableSlots only works with biped mechs
      const expectedCapacity = BIPED_LOCATIONS.reduce<
        Partial<Record<MechLocation, number>>
      >((acc, location) => {
        acc[location] = capacityForLocation(location);
        return acc;
      }, {});

      const countByLocation = result.assignments.reduce<
        Record<MechLocation, number>
      >(
        (acc, assignment) => {
          acc[assignment.location] = (acc[assignment.location] ?? 0) + 1;
          return acc;
        },
        {} as Record<MechLocation, number>,
      );

      Object.entries(expectedCapacity).forEach(([location, capacity]) => {
        expect(countByLocation[location as MechLocation]).toBe(capacity);
      });

      const headAssignment = result.assignments.find(
        (a) => a.location === MechLocation.HEAD,
      );
      expect(headAssignment?.slots).toEqual([3]);

      const ctSlots = result.assignments
        .filter((a) => a.location === MechLocation.CENTER_TORSO)
        .flatMap((a) => a.slots);
      expect(ctSlots).toEqual([10, 11]);

      expect(result.unassigned).toHaveLength(3);
    });

    it('should fill only locations present on a quad', () => {
      const unhittables = Array.from({ length: 25 }, (_, index) =>
        createUnhittable(index),
      );

      const result = fillUnhittableSlots(
        unhittables,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
        MechConfiguration.QUAD,
      );

      expect(result.unassigned).toEqual([]);
      expect(
        result.assignments.every((assignment) =>
          QUAD_LOCATIONS.includes(assignment.location),
        ),
      ).toBe(true);
      expect(
        result.assignments.map((assignment) => assignment.location),
      ).toContain(MechLocation.FRONT_LEFT_LEG);
      expect(
        result.assignments.map((assignment) => assignment.location),
      ).not.toContain(MechLocation.LEFT_ARM);
    });
  });

  describe('compactEquipmentSlots()', () => {
    it('should compact equipment to lowest slots', () => {
      const equipment: IMountedEquipmentInstance[] = [
        createEquipment({
          instanceId: 'equip-1',
          equipmentId: 'large-pulse',
          name: 'Large Pulse Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
          criticalSlots: 2,
          location: MechLocation.LEFT_ARM,
          slots: [9, 10],
        }),
        createEquipment({
          instanceId: 'equip-2',
          equipmentId: 'small-laser',
          name: 'Small Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
          criticalSlots: 1,
          location: MechLocation.LEFT_ARM,
          slots: [11],
        }),
      ];

      const result = compactEquipmentSlots(
        equipment,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      const leftArmAssignments = result.assignments.filter(
        (a) => a.location === MechLocation.LEFT_ARM,
      );
      expect(leftArmAssignments).toEqual([
        {
          instanceId: 'equip-1',
          location: MechLocation.LEFT_ARM,
          slots: [4, 5],
        },
        { instanceId: 'equip-2', location: MechLocation.LEFT_ARM, slots: [6] },
      ]);
    });

    it('should leave an over-capacity location unchanged as one atomic batch', () => {
      const equipment = [
        createEquipment({
          instanceId: 'large-item',
          criticalSlots: 5,
          location: MechLocation.LEFT_ARM,
          slots: [4, 5, 6, 7, 8],
        }),
        createEquipment({
          instanceId: 'second-item',
          criticalSlots: 4,
          location: MechLocation.LEFT_ARM,
          slots: [8, 9, 10, 11],
        }),
      ];

      const result = compactEquipmentSlots(
        equipment,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      expect(result.assignments).toEqual([]);
      expect(result.unassigned).toEqual(['large-item', 'second-item']);
    });

    it('should report an item that cannot occupy contiguous free slots', () => {
      const equipment = [
        createEquipment({
          instanceId: 'head-item',
          criticalSlots: 2,
          location: MechLocation.HEAD,
          slots: [3, 4],
        }),
      ];

      const result = compactEquipmentSlots(
        equipment,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      expect(result.assignments).toEqual([]);
      expect(result.unassigned).toEqual(['head-item']);
    });
  });

  describe('sortEquipmentBySize()', () => {
    it('should sort equipment by size', () => {
      const equipment: IMountedEquipmentInstance[] = [
        createEquipment({
          instanceId: 'alpha',
          equipmentId: 'alpha',
          name: 'Alpha Cannon',
          category: EquipmentCategory.MISC_EQUIPMENT,
          criticalSlots: 2,
          location: MechLocation.LEFT_ARM,
          slots: [8, 9],
        }),
        createEquipment({
          instanceId: 'zeta',
          equipmentId: 'zeta',
          name: 'Zeta Cannon',
          category: EquipmentCategory.MISC_EQUIPMENT,
          criticalSlots: 2,
          location: MechLocation.LEFT_ARM,
          slots: [10, 11],
        }),
        createEquipment({
          instanceId: 'beta',
          equipmentId: 'beta',
          name: 'Beta Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
          criticalSlots: 1,
          location: MechLocation.LEFT_ARM,
          slots: [6],
        }),
      ];

      const result = sortEquipmentBySize(
        equipment,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      const assignments = result.assignments.filter(
        (a) => a.location === MechLocation.LEFT_ARM,
      );
      expect(assignments.map((a) => a.instanceId)).toEqual([
        'alpha',
        'zeta',
        'beta',
      ]);
      expect(assignments[0].slots).toEqual([4, 5]);
      expect(assignments[1].slots).toEqual([6, 7]);
      expect(assignments[2].slots).toEqual([8]);
    });

    it('should not publish a partial sorted layout when the location cannot fit', () => {
      const equipment = [
        createEquipment({
          instanceId: 'largest-item',
          name: 'Largest Item',
          criticalSlots: 5,
          location: MechLocation.LEFT_ARM,
          slots: [4, 5, 6, 7, 8],
        }),
        createEquipment({
          instanceId: 'smaller-item',
          name: 'Smaller Item',
          criticalSlots: 4,
          location: MechLocation.LEFT_ARM,
          slots: [8, 9, 10, 11],
        }),
      ];

      const result = sortEquipmentBySize(
        equipment,
        EngineType.STANDARD,
        250,
        GyroType.STANDARD,
      );

      expect(result.assignments).toEqual([]);
      expect(result.unassigned).toEqual(['largest-item', 'smaller-item']);
    });
  });
});
