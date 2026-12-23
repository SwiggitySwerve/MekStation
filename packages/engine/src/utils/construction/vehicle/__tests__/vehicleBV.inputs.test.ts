/**
 * Focused vehicle BV input completeness & fail-closed structural tests.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - loaders/BLKTankFile.java:82-90,152-167,175-201 (tonnage, motion_type, cruiseMP, armor 4-6 / 6-8)
 * - loaders/BLKVTOLFile.java:74-86,103-115,123-140 (armor 5-6)
 * - loaders/BLKSupportTankFile.java:74-86,100-105,115-134 (armor 4-6)
 * - loaders/BLKSupportVTOLFile.java:74-86,100-105,115-132 (armor 5-6)
 * - loaders/BLKLargeSupportTankFile.java:74-86,103-108,118-137 (armor 6-8)
 * - units/Tank.java:537-542,1607-1616 (locations >= 5; autoSetInternal ceil(weight/10), LOC_BODY ARMOR_NA)
 * - units/VTOL.java:734-736; units/SuperHeavyTank.java:333-338; units/LargeSupportTank.java:284-289
 * - units/Entity.java:4607-4626,4724-4732 (initializeArmor, getTotalArmor, getTotalInternal)
 * - battleValue/BVCalculator.java:492-514; battleValue/CombatVehicleBVCalculator.java:85-110,139-159
 */
import { readFileSync } from 'fs';
import * as path from 'path';

import { UnitContract } from '@/types/contracts';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import { calculateBattleValueForUnit } from '../../battleValueCalculations';
import { calculateUnitBV } from '../../bvAdapter';
import {
  contractUnitToBVUnit,
  contractVehicleToBVUnit,
  type IContractBVSource,
  type IContractBVVehicle,
} from '../../contractBVUnitAdapter';
import {
  calculateVehicleBVFromUnit,
  toVehicleBVInput,
  toVehicleBVInputFromUnit,
  type VehicleBVStateSubset,
  type VehicleBVUnitSubset,
} from '../vehicleBVAdapter';

function loadVehicleContract(id: string) {
  const base = path.join(process.cwd(), 'public/data/units/vehicles');
  const index: { units: { id: string; path: string }[] } = JSON.parse(
    readFileSync(path.join(base, 'index.json'), 'utf8'),
  );
  const entry = index.units.find((unit) => unit.id === id);
  if (!entry) throw new Error(`Missing vehicle fixture ${id}`);
  return UnitContract.parse(
    JSON.parse(readFileSync(path.join(base, entry.path), 'utf8')),
  );
}

function toVehicleSource(
  contract: ReturnType<typeof loadVehicleContract>,
): IContractBVSource {
  if (contract.tonnage === undefined || !contract.movement || !contract.armor) {
    throw new Error(`Missing construction facts for ${contract.id}`);
  }
  return {
    ...contract,
    tonnage: contract.tonnage,
    movement: contract.movement as IContractBVSource['movement'],
    armor: contract.armor,
  };
}

function baseDomainVehicle(
  overrides: Partial<VehicleBVUnitSubset> = {},
): VehicleBVUnitSubset {
  return {
    unitType: UnitType.VEHICLE,
    motionType: GroundMotionType.TRACKED,
    tonnage: 60,
    movement: { cruiseMP: 3, flankMP: 5, jumpMP: 0 },
    totalArmorPoints: 80,
    armorType: 'STANDARD',
    armorByLocation: { Front: 20, Right: 15, Left: 15, Rear: 10, Turret: 20 },
    structureLocations: ['Front', 'Right', 'Left', 'Rear', 'Turret'],
    equipment: [],
    ...overrides,
  };
}

function baseStoreState(
  overrides: Partial<VehicleBVStateSubset> = {},
): VehicleBVStateSubset {
  return {
    unitType: UnitType.VEHICLE,
    motionType: GroundMotionType.TRACKED,
    tonnage: 30,
    cruiseMP: 4,
    armorType: 'standard',
    armorAllocation: { Front: 10, Right: 8, Left: 8, Rear: 6 },
    structureType: 'standard',
    turret: null,
    secondaryTurret: null,
    barRating: null,
    equipment: [],
    ...overrides,
  };
}

describe('Vehicle BV fail-closed structural & hull input guards', () => {
  describe('AC-2 Carrier empty/body-only hull locations must not yield plausible BV', () => {
    it('rejects AC-2 Carrier with armor.byLocation: {} at calculateUnitBV and calculation path instead of returning 235', () => {
      const ac2 = loadVehicleContract('ac-2-carrier');
      expect(calculateUnitBV(ac2)).toBe(403);

      const emptyHull = {
        ...ac2,
        armor: { ...ac2.armor!, byLocation: {} },
      };
      expect(() => calculateUnitBV(emptyHull)).toThrow(/no armored locations/i);

      const adapted = contractVehicleToBVUnit(
        toVehicleSource(UnitContract.parse(emptyHull)),
      );
      expect(adapted.armorByLocation).toEqual({});
      expect(adapted.structureLocations).toEqual([]);
      expect(() => calculateBattleValueForUnit(adapted)).toThrow(
        /no armored locations/i,
      );
      expect(() => calculateVehicleBVFromUnit(adapted)).toThrow(
        /no armored locations/i,
      );
    });

    it('rejects Body-only armor.byLocation across Vehicle, VTOL, Support Vehicle, and SupportVehicle', () => {
      const ac2 = loadVehicleContract('ac-2-carrier');
      for (const [unitType, motionType] of [
        ['Vehicle', 'Tracked'],
        ['VTOL', 'VTOL'],
        ['Support Vehicle', 'Tracked'],
        ['SupportVehicle', 'Tracked'],
      ] as const) {
        const bodyOnly = {
          ...ac2,
          unitType,
          motionType,
          armor: { ...ac2.armor!, byLocation: { BODY: 0 } },
        };
        expect(() => calculateUnitBV(bodyOnly)).toThrow(
          /no armored locations/i,
        );
      }
    });
  });

  describe('corrupt structural and numeric inputs fail closed', () => {
    it('rejects non-positive and non-finite tonnage even when armor and weapons would yield positive BV', () => {
      const ac2 = loadVehicleContract('ac-2-carrier');
      for (const badTonnage of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() =>
          contractVehicleToBVUnit({
            ...toVehicleSource(ac2),
            tonnage: badTonnage,
          }),
        ).toThrow(/tonnage/i);
        expect(() =>
          toVehicleBVInputFromUnit(baseDomainVehicle({ tonnage: badTonnage })),
        ).toThrow(/tonnage/i);
        expect(() =>
          toVehicleBVInput(baseStoreState({ tonnage: badTonnage })),
        ).toThrow(/tonnage/i);
      }
    });

    it('rejects unknown or missing motionType on domain vehicle BV path', () => {
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            motionType: 'Walker' as unknown as GroundMotionType,
          }),
        ),
      ).toThrow(/motionType/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            motionType: undefined as unknown as GroundMotionType,
          }),
        ),
      ).toThrow(/motionType/i);
    });

    it('rejects missing, negative, or non-finite movement values on contract, domain, and store paths', () => {
      const ac2Source = toVehicleSource(loadVehicleContract('ac-2-carrier'));
      expect(() =>
        contractVehicleToBVUnit({
          ...ac2Source,
          movement: { cruiseMP: -1, flankMP: 5 },
        }),
      ).toThrow(/movement\.cruiseMP/i);
      expect(() =>
        contractVehicleToBVUnit({
          ...ac2Source,
          movement: { cruiseMP: 3, flankMP: -2 },
        }),
      ).toThrow(/movement\.flankMP/i);
      expect(() =>
        contractVehicleToBVUnit({
          ...ac2Source,
          movement: { cruiseMP: 3, flankMP: 5, jumpMP: -1 },
        }),
      ).toThrow(/movement\.jumpMP/i);
      expect(() =>
        contractVehicleToBVUnit({
          ...ac2Source,
          movement: { cruiseMP: Number.NaN, flankMP: 5 },
        }),
      ).toThrow(/movement\.cruiseMP/i);

      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            movement: undefined as unknown as VehicleBVUnitSubset['movement'],
          }),
        ),
      ).toThrow(/movement/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            movement: { cruiseMP: -1, flankMP: 5, jumpMP: 0 },
          }),
        ),
      ).toThrow(/movement\.cruiseMP/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            movement: {
              cruiseMP: 3,
              flankMP: Number.POSITIVE_INFINITY,
              jumpMP: 0,
            },
          }),
        ),
      ).toThrow(/movement\.flankMP/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            movement: { cruiseMP: 3, flankMP: 5, jumpMP: -2 },
          }),
        ),
      ).toThrow(/movement\.jumpMP/i);
      expect(() => toVehicleBVInput(baseStoreState({ cruiseMP: -1 }))).toThrow(
        /movement\.cruiseMP/i,
      );
    });

    it('rejects corrupt structureLocations and mismatched/inherited armorByLocation on non-patchwork domain units', () => {
      expect(() =>
        toVehicleBVInputFromUnit(baseDomainVehicle({ structureLocations: [] })),
      ).toThrow(/no armored locations/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            structureLocations: ['Body'],
            armorByLocation: { Body: 0 },
          }),
        ),
      ).toThrow(/no armored locations/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            structureLocations: 'Front' as unknown as string[],
          }),
        ),
      ).toThrow(/structureLocations/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            structureLocations: ['Front', 'Front', 'Right', 'Left', 'Rear'],
          }),
        ),
      ).toThrow(/duplicate.*Front/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            structureLocations: ['__proto__', 'Front'],
          }),
        ),
      ).toThrow(/invalid installed armor location/i);
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            armorByLocation: { Front: 20, Right: 15, Left: 15, Turret: 20 },
          }),
        ),
      ).toThrow(/missing armor points at Rear/i);

      const inherited = Object.assign(Object.create({ Rear: 10 }), {
        Front: 20,
        Right: 15,
        Left: 15,
        Turret: 20,
      }) as Record<string, number>;
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({ armorByLocation: inherited }),
        ),
      ).toThrow(/missing armor points at Rear/i);
    });

    it('rejects negative, fractional, non-finite, non-number, or array armor points instead of masking or subtracting them', () => {
      const ac2Source = toVehicleSource(loadVehicleContract('ac-2-carrier'));
      for (const badPoints of [
        -10,
        10.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '20' as unknown as number,
      ]) {
        expect(() =>
          contractVehicleToBVUnit({
            ...ac2Source,
            armor: {
              ...ac2Source.armor,
              byLocation: { FRONT: badPoints, RIGHT: 20, LEFT: 20, REAR: 10 },
            },
          }),
        ).toThrow(/armor points/i);

        expect(() =>
          toVehicleBVInputFromUnit(
            baseDomainVehicle({
              structureLocations: undefined,
              armorByLocation: {
                Front: badPoints,
                Right: 20,
                Left: 20,
                Rear: 10,
              },
            }),
          ),
        ).toThrow(/armor points/i);
      }

      expect(() =>
        contractVehicleToBVUnit({
          ...ac2Source,
          armor: {
            ...ac2Source.armor,
            byLocation: [20, 15, 15, 10] as unknown as Record<string, number>,
          },
        }),
      ).toThrow(/armor\.byLocation/i);

      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({
            structureLocations: undefined,
            armorByLocation: [20, 15, 15, 10] as unknown as Record<
              string,
              number
            >,
          }),
        ),
      ).toThrow(/armorByLocation/i);
    });

    it('rejects missing, negative, or non-finite totalArmorPoints when armorByLocation is absent', () => {
      for (const badTotal of [
        undefined as unknown as number,
        -5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '40' as unknown as number,
      ]) {
        expect(() =>
          toVehicleBVInputFromUnit(
            baseDomainVehicle({
              structureLocations: undefined,
              armorByLocation: undefined,
              totalArmorPoints: badTotal,
            }),
          ),
        ).toThrow(/totalArmorPoints/i);
      }
    });

    it('rejects out-of-range or non-integer Support Vehicle BAR ratings', () => {
      const sv = loadVehicleContract('ac-2-carrier-primitive');
      for (const badBar of [-1, 11, 5.5, Number.NaN]) {
        expect(() =>
          contractVehicleToBVUnit({
            ...toVehicleSource(sv),
            armor: { ...sv.armor!, barRating: badBar },
          }),
        ).toThrow(/barRating/i);

        expect(() =>
          toVehicleBVInputFromUnit(
            baseDomainVehicle({
              unitType: UnitType.SUPPORT_VEHICLE,
              barRating: badBar,
            }),
          ),
        ).toThrow(/barRating/i);
      }
    });

    it('rejects non-vehicle unitType passed to toVehicleBVInputFromUnit', () => {
      expect(() =>
        toVehicleBVInputFromUnit(
          baseDomainVehicle({ unitType: UnitType.BATTLEMECH }),
        ),
      ).toThrow(/unitType/i);
    });

    it.each([
      ['ac-2-carrier', undefined],
      ['hte-micro-copter', undefined],
      ['ac-2-carrier-primitive', 'SupportVehicle'],
    ] as const)(
      'rejects %s missing serialized armor before domain dispatch',
      (id, unitType) => {
        const { armor: _dropped, ...partial } = loadVehicleContract(id);
        expect(() =>
          calculateUnitBV(unitType ? { ...partial, unitType } : partial),
        ).toThrow('Missing required BV fact: armor');
      },
    );
  });

  describe('preserves legitimate zero armor, sparse shapes, family dispatch, and canonical BV', () => {
    it('preserves canonical low-mass zero-armor and BAR support vehicles', () => {
      expect(calculateUnitBV(loadVehicleContract('ac-2-carrier'))).toBe(403);
      expect(calculateUnitBV(loadVehicleContract('hte-micro-copter'))).toBe(7);
      expect(calculateUnitBV(loadVehicleContract('whitestreak-jetski'))).toBe(
        5,
      );
      expect(calculateUnitBV(loadVehicleContract('air-car'))).toBe(75);

      const primitiveSv = loadVehicleContract('ac-2-carrier-primitive');
      const spacedBV = calculateUnitBV(primitiveSv);
      const compactBV = calculateUnitBV({
        ...primitiveSv,
        unitType: 'SupportVehicle',
      });
      expect(spacedBV).toBeGreaterThan(0);
      expect(compactBV).toBe(spacedBV);
    });

    it('preserves explicit zero-armor locations, zero-MP trailers, and ignores stale totalArmorPoints when locations are explicit', () => {
      const zeroArmor = toVehicleBVInputFromUnit(
        baseDomainVehicle({
          movement: { cruiseMP: 0, flankMP: 0, jumpMP: 0 },
          totalArmorPoints: 99,
          armorByLocation: { Front: 0, Right: 0, Left: 0, Rear: 0 },
          structureLocations: ['Front', 'Right', 'Left', 'Rear'],
        }),
      );
      expect(zeroArmor.totalArmorPoints).toBe(0);
      expect(zeroArmor.totalStructurePoints).toBe(24);
      expect(
        calculateVehicleBVFromUnit(
          baseDomainVehicle({
            movement: { cruiseMP: 0, flankMP: 0, jumpMP: 0 },
            totalArmorPoints: 0,
            armorByLocation: { Front: 0, Right: 0, Left: 0, Rear: 0 },
            structureLocations: ['Front', 'Right', 'Left', 'Rear'],
          }),
        ).final,
      ).toBeGreaterThan(0);
    });

    it('preserves supported sparse normalized shapes and editor states', () => {
      // Sparse non-patchwork domain unit without armorByLocation or structureLocations
      const sparseDomain = toVehicleBVInputFromUnit({
        unitType: UnitType.VTOL,
        motionType: GroundMotionType.VTOL,
        tonnage: 20,
        movement: { cruiseMP: 8, flankMP: 12, jumpMP: 0 },
        totalArmorPoints: 40,
        armorType: 'standard',
        equipment: [],
      });
      expect(sparseDomain.totalArmorPoints).toBe(40);
      expect(sparseDomain.totalStructurePoints).toBe(10);

      // Single-location zero-armor contract probe (matches equipmentParity / massParity)
      const singleLocProbe = contractUnitToBVUnit({
        id: 'sparse-probe',
        unitType: 'Vehicle',
        tonnage: 30,
        motionType: 'Tracked',
        movement: { cruiseMP: 4, flankMP: 6 },
        armor: { type: 'STANDARD', byLocation: { FRONT: 0 } },
        equipment: [],
      }) as IContractBVVehicle;
      const probeResult = calculateBattleValueForUnit(singleLocProbe);
      expect(probeResult?.kind).toBe('vehicle');
      expect(probeResult?.breakdown.final).toBeGreaterThan(0);

      // Domain unit with Body in structureLocations omitted from armorByLocation
      const withBody = toVehicleBVInputFromUnit(
        baseDomainVehicle({
          structureLocations: ['Body', 'Front', 'Right', 'Left', 'Rear'],
          armorByLocation: { Front: 10, Right: 10, Left: 10, Rear: 10 },
          totalArmorPoints: 40,
        }),
      );
      expect(withBody.totalArmorPoints).toBe(40);
      expect(withBody.totalStructurePoints).toBe(24);

      // Editor state with empty armorAllocation + dual turrets installed
      const dualTurretEditor = toVehicleBVInput(
        baseStoreState({
          tonnage: 55,
          motionType: GroundMotionType.HOVER,
          armorAllocation: {},
          turret: { type: TurretType.DUAL },
          secondaryTurret: { type: TurretType.SINGLE },
        }),
      );
      expect(dualTurretEditor.totalArmorPoints).toBe(0);
      expect(dualTurretEditor.totalStructurePoints).toBe(48);
    });
  });
});
