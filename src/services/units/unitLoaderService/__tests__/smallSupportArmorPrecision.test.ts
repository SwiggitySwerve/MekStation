import { ArmorTypeEnum } from '@/types/construction/ArmorType';
/**
 * MegaMek 48fcb2f64 Entity.java:13145-13162, RoundWeight.java:58-68,92-96,
 * EntityWeightClass.java:76,92-93, TestSupportVehicle.java:585-617.
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */
import { UnitContract } from '@/types/contracts';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getSupportVehicleBarArmorWeight } from '@/utils/construction/vehicle/armor';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import { getVehicleArmorEditorFigures } from '@/utils/construction/vehicle/editorArmor';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';
import { normalizeVehicleConfiguration } from '../vehicleMapping';

const common = {
  id: 'small-armor',
  name: 'Support armor',
  chassis: 'Support',
  model: 'Armor',
  techBase: 'INNER_SPHERE',
  engine: { type: 'ICE', rating: 30 },
  equipment: [],
};

describe('armor component increments', () => {
  // ArmorType.java:1837-2084. Each table entry is an integral number of kg.
  it.each([
    [55, 7, 2.035],
    [87, 9, 4.089],
  ])(
    '%d points of BAR %d at tech F never gain a kilogram in conversion',
    (points, bar, mass) => {
      expect(getSupportVehicleBarArmorWeight(points, bar, 5, true)).toBe(mass);
    },
  );

  it('preserves whole kilograms across every BAR and tech rating through 400 points', () => {
    const errors: number[][] = [];
    for (let bar = 2; bar <= 10; bar++) {
      for (let tech = 0; tech < 6; tech++) {
        const kg = Math.round(
          getSupportVehicleBarArmorWeight(1, bar, tech, true) * 1000,
        );
        for (let points = 1; points <= 400; points++) {
          const actual = getSupportVehicleBarArmorWeight(
            points,
            bar,
            tech,
            true,
          );
          if (actual !== (kg * points) / 1000)
            errors.push([bar, tech, points, actual]);
        }
      }
    }
    expect(errors.slice(0, 3)).toEqual([]);
  });

  it.each([
    [4.5, 0.313],
    [4.999, 0.313],
    [5, 0.5],
  ])(
    'loads five standard points at the correct increment on a %d t ground vehicle',
    (tonnage, expected) => {
      const vehicle = normalizeVehicleConfiguration({
        ...common,
        tonnage,
        unitType: 'Support Vehicle',
        motionType: 'Wheeled',
        movement: { cruiseMP: 4, flankMP: 6 },
        armor: {
          type: 'STANDARD',
          byLocation: { FRONT: 5, LEFT: 0, RIGHT: 0, REAR: 0 },
        },
      });
      expect(vehicle.usesBarArmor).toBe(false);
      expect(vehicle.armorTonnage).toBe(expected);
    },
  );

  it.each([
    [4.5, 0.313],
    [4.999, 0.313],
    [5, 0.5],
  ])(
    'loads five standard points at the correct increment on a %d t fixed-wing support vehicle',
    (tonnage, expected) => {
      const definition = UnitContract.parse({
        ...common,
        tonnage,
        unitType: 'Conventional Fighter',
        subType: 'FixedWingSupport',
        motionType: 'AERODYNE',
        movement: { safeThrust: 4, maxThrust: 6 },
        armor: {
          type: 'STANDARD',
          byArc: { NOSE: 5, LEFT_WING: 0, RIGHT_WING: 0, AFT: 0 },
        },
        heatSinks: { count: 0, type: 'SINGLE' },
        fuel: 40,
      });
      if (!isDefinitionForFamily('aerospace', definition))
        throw new Error('Unexpected family');
      const state = mapAerospaceDefinitionToState(definition);
      expect(state.isFixedWingSupport).toBe(true);
      expect(state.armorTonnage).toBe(expected);
    },
  );

  it.each([
    // The editor ceiling uses 13 × 63 kg. Installed mass rounds the total.
    // MegaMek 48fcb2f64 TestSupportVehicle.java:630-639 and
    // MegaMekLab 62bf19360382 UnitUtil.java:844-851.
    [4.5, UnitType.SUPPORT_VEHICLE, 13, 0.819],
    [4.999, UnitType.SUPPORT_VEHICLE, 13, 0.819],
    [5, UnitType.SUPPORT_VEHICLE, 14, 1],
    [4.5, UnitType.VEHICLE, 55, 3.5],
  ] as const)(
    'uses the installed armor class for a %d t %s editor limit',
    (tonnage, unitType, points, weight) => {
      const profile = getVehicleArmorProfile({
        tonnage,
        unitType,
        motionType: GroundMotionType.WHEELED,
        usesBarArmor: false,
      });
      expect(
        getVehicleArmorEditorFigures({
          tonnage,
          profile,
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 0.5,
          armorAllocation: { Front: 5 },
        }),
      ).toMatchObject({ maxTotalArmor: points, maxUsefulTonnage: weight });
    },
  );
});
