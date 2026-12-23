/**
 * Phase 2 VehicleUnitHandler calculateWeight & validate tests for current
 * edited represented combat vehicles, scratch controls, explicit budget
 * semantics, missing-term honesty, and genuine nonstandard subclasses.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:149-150,584-616,993-1033,1078-1094`
 *   - `verifier/TestTank.java:87-96,148-151,178-271,297-299`
 *   - `loaders/BLKTankFile.java:82-203,243-274,284-314`
 *   - `units/Entity.java:13145-13164`
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:135-137` (`<tank><maxOverweight>0</maxOverweight>`)
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Era, RulesLevel, TechBase, WeightClass } from '@/types/enums';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  TurretType,
  type IVehicle,
  type IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';

import { VehicleUnitHandler } from '../VehicleUnitHandler';
import unavailableRef from './fixtures/native-tank-unavailable-totals.reference.json';
import noneTrailers from './fixtures/none-trailers.json';
import locationsFixture from './fixtures/vehicle-handler-locations.pinned-sources.json';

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
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

const parser = new BlkParserService();
const handler = new VehicleUnitHandler();

function parseTankFromBlk(content: string): IVehicle {
  const doc = parser.parse(content);
  if (!doc.success) throw new Error(JSON.stringify(doc.error));
  const res = handler.parse(doc.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

function makeGaussMount(index: number): IVehicleMountedEquipment {
  return {
    id: `extra-gauss-${index}`,
    equipmentId: 'ISGaussRifle',
    name: 'ISGaussRifle',
    location: VehicleLocation.FRONT,
    isRearMounted: false,
    isTurretMounted: false,
    isSponsonMounted: false,
  };
}

function createScratchTank(overrides: Partial<IVehicle> = {}): IVehicle {
  // 60 t Tracked Fusion 240: engine 17.5 + structure 6 + controls 3 + armor 4 (64 pts) = 30.5 t
  return {
    id: 'scratch-tank-1',
    name: 'Scratch Control Tank',
    unitType: UnitType.VEHICLE,
    tonnage: 60,
    weightClass: WeightClass.HEAVY,
    techBase: TechBase.INNER_SPHERE,
    era: Era.CLAN_INVASION,
    rulesLevel: RulesLevel.STANDARD,
    metadata: {
      chassis: 'Scratch Control',
      model: 'SC-1',
      year: 3050,
      rulesLevel: RulesLevel.STANDARD,
      era: Era.CLAN_INVASION,
    },
    introductionYear: 3050,
    battleValue: 0,
    cost: 0,
    totalWeight: 30.5,
    remainingTonnage: 29.5,
    isValid: true,
    validationErrors: [],
    motionType: GroundMotionType.TRACKED,
    movement: { cruiseMP: 4, flankMP: 6, jumpMP: 0 },
    engineType: 0,
    clanEngine: false,
    engineRating: 240,
    armorType: 0,
    armorTechLevel: 1,
    armor: [20, 16, 16, 12],
    armorByLocation: {
      [VehicleLocation.FRONT]: 20,
      [VehicleLocation.RIGHT]: 16,
      [VehicleLocation.LEFT]: 16,
      [VehicleLocation.REAR]: 12,
      [VehicleLocation.TURRET]: 0,
      [VehicleLocation.TURRET_2]: 0,
      [VehicleLocation.BODY]: 0,
    },
    structureLocations: [
      VehicleLocation.FRONT,
      VehicleLocation.RIGHT,
      VehicleLocation.LEFT,
      VehicleLocation.REAR,
    ],
    totalArmorPoints: 64,
    maxArmorPoints: 250,
    internalStructureType: 0,
    equipment: [],
    isSuperheavy: false,
    hasEnvironmentalSealing: false,
    hasFlotationHull: false,
    isAmphibious: false,
    hasTrailerHitch: false,
    isTrailer: false,
    transporters: [],
    ...overrides,
  };
}

describe('VehicleUnitHandler calculateWeight and validate (Phase 2)', () => {
  describe('imported stock combat vehicles', () => {
    it.each(unavailableRef.fixtures)(
      'calculates exact pinned stock total for $path',
      (row) => {
        const unit = parseTankFromBlk(row.content);
        expect(handler.calculateWeight(unit)).toBe(row.expected.total);
        expect(unit.totalWeight).toBe(row.expected.total);
        const validation = handler.validate(unit);
        expect(validation.isValid).toBe(row.javaValid);
      },
    );

    it('calculates exact stock weight for engine-less trailer (J-27 Trailer: 10 t)', () => {
      const trailer = parseTankFromBlk(noneTrailers[0].content);
      // 10 t Tracked NONE engine + hasNoControlSystems: structure 1 + armor 1 (16 pts) + cargo 8 + hitch 0 = 10 t
      expect(handler.calculateWeight(trailer)).toBe(10);
      expect(trailer.totalWeight).toBe(10);
      expect(handler.validate(trailer).isValid).toBe(true);
    });

    it('calculates exact stock weight for SuperHeavy and Dual-Turret pinned tanks', () => {
      const devRow = locationsFixture.rows.find((r) =>
        r.path.includes('Devastator II Superheavy Tank'),
      )!;
      const dev = parseTankFromBlk(devRow.content);
      expect(handler.calculateWeight(dev)).toBe(dev.totalWeight);
      expect(handler.validate(dev).isValid).toBe(true);

      const zephRow = locationsFixture.rows.find((r) =>
        r.path.includes('Zephyros Infantry Support Vehicle (Dual Turret)'),
      )!;
      const zeph = parseTankFromBlk(zephRow.content);
      expect(handler.calculateWeight(zeph)).toBe(zeph.totalWeight);
      expect(handler.validate(zeph).isValid).toBe(true);
    });
  });

  describe('current edited represented vehicles and +150 t overweight detection', () => {
    it('rejects a stock 60 t tank bloated by +150 t (10 IS Gauss Rifles) even with stale totalWeight', () => {
      const thumperRow = unavailableRef.fixtures.find((r) =>
        r.path.includes('Thumper Artillery Vehicle TAV-1.blk'),
      )!;
      const stock = parseTankFromBlk(thumperRow.content);
      expect(stock.tonnage).toBe(60);
      expect(stock.totalWeight).toBe(60);
      expect(handler.calculateWeight(stock)).toBe(60);
      expect(handler.validate(stock).isValid).toBe(true);

      // Append 10 IS Gauss Rifles (+150 t) without touching stale totalWeight (60 t).
      const bloated: IVehicle = {
        ...stock,
        equipment: [
          ...stock.equipment,
          ...Array.from({ length: 10 }, (_, i) => makeGaussMount(i)),
        ],
      };
      expect(bloated.totalWeight).toBe(60);
      expect(handler.calculateWeight(bloated)).toBe(210);

      const validation = handler.validate(bloated);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Total weight (210.00t) exceeds tonnage (60t)',
      );
    });

    it('recomputes mass on turret weapons, engine edits, motion lift, controls toggle, and transporters', () => {
      const base = createScratchTank();
      expect(handler.calculateWeight(base)).toBe(30.5);

      // Toggle hasNoControlSystems: drops 3 t controls -> 27.5 t
      const noControls = { ...base, hasNoControlSystems: true };
      expect(handler.calculateWeight(noControls)).toBe(27.5);

      // Switch to Hydrofoil (not superheavy at 60 t): adds ceil(60/10) = 6 t lift -> 36.5 t
      const hydrofoil = { ...base, motionType: GroundMotionType.HYDROFOIL };
      expect(handler.calculateWeight(hydrofoil)).toBe(36.5);

      // Switch to Hover (60 t > 50 t is SuperHeavy Hover, BLKTankFile.java:95-99):
      // adds +6 t lift AND doubles structure 6 -> 12 t (+6 t) -> 42.5 t
      const hover = { ...base, motionType: GroundMotionType.HOVER };
      expect(handler.calculateWeight(hover)).toBe(42.5);

      // Switch to XL Fusion (code 2): engine drops 17.5 -> 9.0 (-8.5 t) -> 22.0 t
      const xl = { ...base, engineType: 2 };
      expect(handler.calculateWeight(xl)).toBe(22);

      // Add a 15 t Gauss Rifle into an installed single turret -> +15 t weapon + 1.5 t turret = +16.5 t -> 47 t
      const turreted: IVehicle = {
        ...base,
        turret: { type: TurretType.SINGLE, rotationArc: 360 },
        equipment: [
          {
            ...makeGaussMount(0),
            location: VehicleLocation.TURRET,
            isTurretMounted: true,
          },
        ],
      };
      expect(handler.calculateWeight(turreted)).toBe(47);

      // Adding turret armor to a previously turretless parsed layout (without updating structureLocations)
      // still weighs the newly installed turret armor points (64 + 32 = 96 pts = 6 t -> +2 t -> 32.5 t).
      const addedTurretArmor: IVehicle = {
        ...base,
        turret: { type: TurretType.SINGLE, rotationArc: 360 },
        armorByLocation: {
          ...base.armorByLocation,
          [VehicleLocation.TURRET]: 32,
        },
      };
      expect(handler.calculateWeight(addedTurretArmor)).toBe(32.5);

      // Add 35 t cargo bay -> 65.5 t (> 60 t) rejected even with stale totalWeight 30.5
      const overloadedCargo: IVehicle = {
        ...base,
        transporters: ['cargobay:35.0:1:1::-1:0'],
      };
      expect(handler.calculateWeight(overloadedCargo)).toBe(65.5);
      expect(handler.validate(overloadedCargo).errors).toContain(
        'Total weight (65.50t) exceeds tonnage (60t)',
      );
    });
  });

  describe('scratch controls and +150 t overweight', () => {
    it('accepts valid scratch control vehicles (with and without controls) and rejects +150 t overweight', () => {
      const validScratch = createScratchTank();
      expect(handler.calculateWeight(validScratch)).toBe(30.5);
      expect(handler.validate(validScratch)).toMatchObject({
        isValid: true,
        errors: [],
      });

      const trailerScratch = createScratchTank({
        engineType: 8,
        engineRating: 0,
        movement: { cruiseMP: 0, flankMP: 0, jumpMP: 0 },
        isTrailer: true,
        hasNoControlSystems: true,
        totalWeight: 10,
      });
      // structure 6 + armor 4 = 10 t
      expect(handler.calculateWeight(trailerScratch)).toBe(10);
      expect(handler.validate(trailerScratch)).toMatchObject({
        isValid: true,
        errors: [],
      });

      const scratchOverweight = createScratchTank({
        totalWeight: 0,
        equipment: Array.from({ length: 10 }, (_, i) => makeGaussMount(i)),
      });
      expect(handler.calculateWeight(scratchOverweight)).toBe(180.5);
      const res = handler.validate(scratchOverweight);
      expect(res.isValid).toBe(false);
      expect(res.errors).toContain(
        'Total weight (180.50t) exceeds tonnage (60t)',
      );
    });
  });

  describe('explicit budget semantics (armor allocation vs totalArmorPoints, and explicit totalWeight)', () => {
    it('never under-charges when armorByLocation exceeds stale totalArmorPoints', () => {
      // Base has 64 pts (4 t) armor, total 30.5 t; bump Front armor to 600 pts -> 644 pts = 40.5 t (+36.5 t -> 67 t > 60 t)
      const base = createScratchTank();
      const bumpedArmor: IVehicle = {
        ...base,
        armorByLocation: {
          ...base.armorByLocation,
          [VehicleLocation.FRONT]: 600,
        },
        // totalArmorPoints intentionally left stale at 64, totalWeight stale at 30.5
      };
      expect(handler.calculateWeight(bumpedArmor)).toBe(67);
      const validation = handler.validate(bumpedArmor);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Total weight (67.00t) exceeds tonnage (60t)',
      );
    });

    it('preserves explicit armor budget when totalArmorPoints exceeds allocated armorByLocation', () => {
      // Base has 64 pts allocated (4 t), raise totalArmorPoints budget to 160 pts (10 t) -> +6 t -> 36.5 t
      const base = createScratchTank({ totalArmorPoints: 160 });
      expect(handler.calculateWeight(base)).toBe(36.5);
    });

    it('drops armor weight to 0 t when both armorByLocation and totalArmorPoints are cleared', () => {
      const base = createScratchTank({
        armor: [0, 0, 0, 0],
        armorByLocation: {
          [VehicleLocation.FRONT]: 0,
          [VehicleLocation.RIGHT]: 0,
          [VehicleLocation.LEFT]: 0,
          [VehicleLocation.REAR]: 0,
          [VehicleLocation.TURRET]: 0,
          [VehicleLocation.TURRET_2]: 0,
          [VehicleLocation.BODY]: 0,
        },
        totalArmorPoints: 0,
      });
      // 30.5 - 4 = 26.5 t
      expect(handler.calculateWeight(base)).toBe(26.5);
    });

    it('still rejects an explicit overweight unit.totalWeight budget even when components weigh less', () => {
      const explicitOver = createScratchTank({ totalWeight: 61 });
      expect(handler.calculateWeight(explicitOver)).toBe(30.5);
      const validation = handler.validate(explicitOver);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toEqual([
        'Total weight (61.00t) exceeds tonnage (60t)',
      ]);
    });
  });

  describe('missing or invalid terms fail honestly', () => {
    it('throws on unresolved equipment mount in calculateWeight without fabricating Total weight in validate', () => {
      const unresolved = createScratchTank({
        equipment: [
          {
            id: 'bad-1',
            equipmentId: 'Unresolved source mount',
            name: 'Unresolved source mount',
            location: VehicleLocation.FRONT,
            isRearMounted: false,
            isTurretMounted: false,
            isSponsonMounted: false,
          },
        ],
      });
      expect(() => handler.calculateWeight(unresolved)).toThrow(
        /weight.*incomplete.*resolved equipment/i,
      );
      expect(
        handler
          .validate(unresolved)
          .errors.filter((e) => e.startsWith('Total weight')),
      ).toEqual([]);
    });

    it.each([
      ['unknown engineType 99', { engineType: 99 }],
      ['invalid installed engineRating 0', { engineRating: 0 }],
      ['out-of-table engineRating 505', { engineRating: 505 }],
      ['NaN engineRating', { engineRating: Number.NaN }],
      [
        'missing movement',
        { movement: undefined as unknown as IVehicle['movement'] },
      ],
      [
        'negative cruiseMP',
        { movement: { cruiseMP: -1, flankMP: 0, jumpMP: 0 } },
      ],
      ['negative totalArmorPoints', { totalArmorPoints: -4 }],
      [
        'negative armorByLocation entry',
        {
          armorByLocation: {
            [VehicleLocation.FRONT]: -1,
            [VehicleLocation.RIGHT]: 16,
            [VehicleLocation.LEFT]: 16,
            [VehicleLocation.REAR]: 12,
            [VehicleLocation.TURRET]: 0,
            [VehicleLocation.TURRET_2]: 0,
            [VehicleLocation.BODY]: 0,
          },
        },
      ],
      ['armorSourceError', { armorSourceError: 'Invalid patchwork armor tag' }],
      ['malformed transporter', { transporters: ['cargobay:notanumber:1:1'] }],
      ['unresolved transporter', { transporters: ['mysterybay:5:1:1'] }],
      [
        'non-finite Omni turret allowance',
        { isOmni: true, baseChassisTurretWeight: Number.NaN },
      ],
    ])(
      'fails honestly in both calculateWeight and validate for %s',
      (_label, patch) => {
        const broken = createScratchTank(patch);
        expect(() => handler.calculateWeight(broken)).toThrow(
          /weight is incomplete/i,
        );
        const validation = handler.validate(broken);
        expect(validation.isValid).toBe(false);
        expect(validation.errors.length).toBeGreaterThan(0);
      },
    );
  });

  describe('genuine nonstandard subclasses fail closed honestly', () => {
    it.each([
      [
        'Endo Steel structure (internalStructureType: 1)',
        { internalStructureType: 1 },
      ],
      [
        'Composite structure (internalStructureType: 5)',
        { internalStructureType: 5 },
      ],
      ['Patchwork armor (armorType: 7)', { armorType: 7 }],
      ['Support BAR armor (armorType: 46)', { armorType: 46 }],
    ])('refuses to approximate %s in calculateWeight', (_label, patch) => {
      const nonstandard = createScratchTank(patch);
      expect(() => handler.calculateWeight(nonstandard)).toThrow(
        /weight is incomplete/i,
      );
    });

    // BLKFile.java:704-735 and BLKTankFile.java:143-151 (48fcb2f64).
    // The unit retains a binary chassis side even with a mixed technology header.
    it('uses the mixed chassis side unless the armor has an explicit technology level', () => {
      const mixed = createScratchTank({
        techBase: TechBase.INNER_SPHERE,
        sourceTechnology: {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.STANDARD,
          isMixedTech: true,
        },
        armorType: 1,
        armorTechLevel: undefined,
      });
      expect(handler.calculateWeight(mixed)).toBe(30.5);
      expect(handler.validate(mixed).isValid).toBe(true);
      const explicitClan = { ...mixed, armorTechLevel: 6 };
      expect(handler.calculateWeight(explicitClan)).toBe(30);
      expect(handler.validate(explicitClan).isValid).toBe(true);
    });

    it('refuses missing chassis identity even if an armor technology level is supplied', () => {
      const invalid = createScratchTank({ armorType: 1, armorTechLevel: 6 });
      Reflect.deleteProperty(invalid, 'techBase');
      expect(() => handler.calculateWeight(invalid)).toThrow(
        /invalid techBase/i,
      );
      expect(handler.validate(invalid).isValid).toBe(false);
    });

    it('rejects non-VEHICLE unitType or VTOL motionType passed into VehicleUnitHandler', () => {
      const vtolMotion = createScratchTank({
        tonnage: 20,
        engineRating: 10,
        motionType: GroundMotionType.VTOL,
        totalWeight: 10,
        remainingTonnage: 10,
      });
      expect(() => handler.calculateWeight(vtolMotion)).toThrow(
        /weight is incomplete/i,
      );
      expect(handler.validate(vtolMotion).isValid).toBe(false);

      const wrongType = createScratchTank({
        unitType: UnitType.SUPPORT_VEHICLE as unknown as UnitType.VEHICLE,
      });
      expect(() => handler.calculateWeight(wrongType)).toThrow(
        /weight is incomplete/i,
      );
      expect(handler.validate(wrongType).isValid).toBe(false);
    });
  });
});
