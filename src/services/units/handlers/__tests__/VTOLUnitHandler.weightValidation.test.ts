/**
 * Phase 2 VTOLUnitHandler calculateWeight & validate tests for current
 * edited represented combat VTOLs, controls/rotor/chin-turret rules,
 * explicit budget semantics, missing-term honesty, nonstandard subclasses,
 * and cross-family type guards.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:149-150,584-616,993-1033,1078-1094`
 *   - `verifier/TestTank.java:87-96,132-141,148-151,178-271,841-880`
 *   - `loaders/BLKVTOLFile.java:69-199`
 *   - `units/VTOL.java:79-86,116-124,728-741`
 *   - `units/Entity.java:13145-13164`
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:135-137` (`<tank><maxOverweight>0</maxOverweight>`)
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { Era, RulesLevel, TechBase, WeightClass } from '@/types/enums';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  TurretType,
  type IVehicle,
  type IVehicleMountedEquipment,
  type IVTOL,
} from '@/types/unit/VehicleInterfaces';

import { VehicleUnitHandler } from '../VehicleUnitHandler';
import { VTOLUnitHandler } from '../VTOLUnitHandler';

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
const handler = new VTOLUnitHandler();
const vehicleHandler = new VehicleUnitHandler();

function parseVtolFromBlk(content: string): IVTOL {
  const doc = parser.parse(content);
  if (!doc.success) throw new Error(JSON.stringify(doc.error));
  const res = handler.parse(doc.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

const PINNED_STOCK_VTOLS = [
  {
    label: 'Hawk Moth II Gunship (25 t IS XL Heavy FF chin turret)',
    expectedTotal: 24,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nHawk Moth II Gunship\n</Name>',
      '<Model>\n\n</Model>',
      '<year>\n3112\n</year>',
      '<type>\nIS Level 2\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<cruiseMP>\n11\n</cruiseMP>',
      '<engine_type>\n2\n</engine_type>',
      '<armor_type>\n6\n</armor_type>',
      '<armor_tech_level>\n7\n</armor_tech_level>',
      '<armor>\n18\n16\n16\n16\n2\n11\n</armor>',
      '<Body Equipment>\nIS Ammo SRM-6\n</Body Equipment>',
      '<Front Equipment>\nSRM 6\nSRM 6\n</Front Equipment>',
      '<Turret Equipment>\nISERMediumLaser\nISERMediumLaser\n</Turret Equipment>',
      '<tonnage>\n25.0\n</tonnage>',
    ].join('\n'),
  },
  {
    label: 'Ferret Light Scout VTOL (Cargo) (5 t Fusion empty-equipment cargo)',
    expectedTotal: 5,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nFerret Light Scout VTOL\n</Name>',
      '<Model>\n(Cargo)\n</Model>',
      '<year>\n2972\n</year>',
      '<type>\nIS Level 1\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<transporters>\ncargobay:2.5:1:1::-1:0\n</transporters>',
      '<cruiseMP>\n15\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<armor_type>\n0\n</armor_type>',
      '<armor_tech_level>\n5\n</armor_tech_level>',
      '<armor>\n0\n0\n0\n0\n0\n</armor>',
      '<tonnage>\n5.0\n</tonnage>',
    ].join('\n'),
  },
  {
    label: 'Kestrel VTOL (ML) (25 t ICE + energy power amp + heat sinks)',
    expectedTotal: 25,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nKestrel VTOL\n</Name>',
      '<Model>\n(ML)\n</Model>',
      '<year>\n3030\n</year>',
      '<type>\nIS Level 1\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<transporters>\ncargobay:0.5:1:0::-1:0\n</transporters>',
      '<cruiseMP>\n12\n</cruiseMP>',
      '<engine_type>\n1\n</engine_type>',
      '<armor_type>\n0\n</armor_type>',
      '<armor_tech_level>\n5\n</armor_tech_level>',
      '<armor>\n8\n5\n5\n4\n2\n</armor>',
      '<Front Equipment>\nMedium Laser\n</Front Equipment>',
      '<tonnage>\n25.0\n</tonnage>',
    ].join('\n'),
  },
  {
    label: 'Skadi Swift Attack VTOL (30 t Clan XL FF chin turret)',
    expectedTotal: 30,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nSkadi Swift Attack VTOL\n</Name>',
      '<Model>\n\n</Model>',
      '<year>\n3099\n</year>',
      '<type>\nClan Level 4\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<cruiseMP>\n10\n</cruiseMP>',
      '<engine_type>\n2\n</engine_type>',
      '<armor_type>\n1\n</armor_type>',
      '<armor_tech_level>\n8\n</armor_tech_level>',
      '<armor>\n23\n16\n16\n16\n2\n13\n</armor>',
      '<Body Equipment>\nClan Ultra AC/10 Ammo\nClan Ultra AC/10 Ammo\n</Body Equipment>',
      '<Front Equipment>\nCLERMicroLaser\nCLERMicroLaser\n</Front Equipment>',
      '<Turret Equipment>\nCLUltraAC10\n</Turret Equipment>',
      '<tonnage>\n30.0\n</tonnage>',
    ].join('\n'),
  },
  {
    label: 'Balac Strike VTOL (Hybrid) (25 t Clan chassis with IS engine flag)',
    expectedTotal: 24.5,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nBalac Strike VTOL\n</Name>',
      '<Model>\n(Hybrid)\n</Model>',
      '<year>\n3090\n</year>',
      '<type>\nClan Level 3\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<cruiseMP>\n10\n</cruiseMP>',
      '<engine_type>\n0\n</engine_type>',
      '<clan_engine>\nfalse\n</clan_engine>',
      '<armor_type>\n1\n</armor_type>',
      '<armor_tech_level>\n6\n</armor_tech_level>',
      '<armor>\n15\n12\n12\n7\n2\n</armor>',
      '<Body Equipment>\nClan Ammo ATM-6\nClan Ammo ATM-6\nCLCASE\nClan Heavy Machine Gun Ammo - Half\n</Body Equipment>',
      '<Front Equipment>\nCLATM6\nCLATM6\nCLHeavyMG\n</Front Equipment>',
      '<tonnage>\n25.0\n</tonnage>',
    ].join('\n'),
  },
  {
    label:
      'Warrior HX-9 Attack Helicopter (21 t IS XL Vehicular Stealth + Jet Booster)',
    expectedTotal: 20.5,
    blk: [
      '<UnitType>\nVTOL\n</UnitType>',
      '<Name>\nWarrior Attack Helicopter\n</Name>',
      '<Model>\nHX-9\n</Model>',
      '<year>\n3073\n</year>',
      '<type>\nIS Level 4\n</type>',
      '<motion_type>\nVTOL\n</motion_type>',
      '<cruiseMP>\n10\n</cruiseMP>',
      '<engine_type>\n2\n</engine_type>',
      '<armor_type>\n22\n</armor_type>',
      '<armor_tech_level>\n7\n</armor_tech_level>',
      '<armor>\n6\n5\n5\n6\n2\n</armor>',
      '<Body Equipment>\nIS Vehicular Stealth\nIS Ammo HVAC/2\nISGuardianECMSuite\nISVTOLJetBooster\n</Body Equipment>',
      '<Front Equipment>\nHyper Velocity Auto Cannon/2\n</Front Equipment>',
      '<tonnage>\n21.0\n</tonnage>',
    ].join('\n'),
  },
] as const;

function makeMount(
  id: string,
  equipmentId: string,
  location: VTOLLocation = VTOLLocation.FRONT,
  overrides: Partial<IVehicleMountedEquipment> = {},
): IVehicleMountedEquipment {
  return {
    id,
    equipmentId,
    name: equipmentId,
    location,
    isRearMounted: false,
    isTurretMounted: location === VTOLLocation.TURRET,
    isSponsonMounted: false,
    ...(location === VTOLLocation.TURRET ? { isChinTurretMounted: true } : {}),
    ...overrides,
  };
}

function createScratchVTOL(overrides: Partial<IVTOL> = {}): IVTOL {
  // 25 t VTOL Fusion 110: engine 5.5 + structure 2.5 + controls 1.5 + lift 2.5 + armor 4.0 (64 pts) = 16.0 t
  return {
    id: 'scratch-vtol-1',
    name: 'Scratch Control VTOL',
    unitType: UnitType.VTOL,
    tonnage: 25,
    weightClass: WeightClass.LIGHT,
    techBase: TechBase.INNER_SPHERE,
    era: Era.CLAN_INVASION,
    rulesLevel: RulesLevel.STANDARD,
    metadata: {
      chassis: 'Scratch Control',
      model: 'VT-1',
      year: 3050,
      rulesLevel: RulesLevel.STANDARD,
      era: Era.CLAN_INVASION,
    },
    introductionYear: 3050,
    battleValue: 0,
    cost: 0,
    totalWeight: 16,
    remainingTonnage: 9,
    isValid: true,
    validationErrors: [],
    motionType: GroundMotionType.VTOL,
    movement: { cruiseMP: 10, flankMP: 15, jumpMP: 0 },
    engineType: 0,
    clanEngine: false,
    engineRating: 110,
    armorType: 0,
    armorTechLevel: 1,
    armor: [20, 14, 14, 14, 2],
    armorByLocation: {
      [VTOLLocation.FRONT]: 20,
      [VTOLLocation.RIGHT]: 14,
      [VTOLLocation.LEFT]: 14,
      [VTOLLocation.REAR]: 14,
      [VTOLLocation.ROTOR]: 2,
      [VTOLLocation.TURRET]: 0,
      [VTOLLocation.BODY]: 0,
    },
    structureLocations: [
      VTOLLocation.FRONT,
      VTOLLocation.RIGHT,
      VTOLLocation.LEFT,
      VTOLLocation.REAR,
      VTOLLocation.ROTOR,
    ],
    totalArmorPoints: 64,
    maxArmorPoints: 127,
    internalStructureType: 0,
    equipment: [],
    transporters: [],
    rotorType: 'Standard',
    rotorHits: 2,
    ...overrides,
  };
}

describe('VTOLUnitHandler calculateWeight and validate (Phase 2)', () => {
  describe('imported stock combat VTOLs', () => {
    it.each(PINNED_STOCK_VTOLS)(
      'calculates exact pinned stock total for $label',
      ({ blk, expectedTotal }) => {
        const unit = parseVtolFromBlk(blk);
        expect(handler.calculateWeight(unit)).toBe(expectedTotal);
        expect(unit.totalWeight).toBe(expectedTotal);
        expect(handler.validate(unit)).toMatchObject({
          isValid: true,
          errors: [],
        });
      },
    );
  });

  describe('current edited represented VTOLs, controls/rotor/chin rules, and overweight detection', () => {
    it('rejects a stock VTOL bloated with +30 t of weapons even with stale totalWeight', () => {
      const stock = parseVtolFromBlk(PINNED_STOCK_VTOLS[0].blk);
      expect(stock.tonnage).toBe(25);
      expect(stock.totalWeight).toBe(24);
      expect(handler.calculateWeight(stock)).toBe(24);
      expect(handler.validate(stock).isValid).toBe(true);

      const bloated: IVTOL = {
        ...stock,
        equipment: [
          ...stock.equipment,
          makeMount('extra-gauss-1', 'ISGaussRifle'),
          makeMount('extra-gauss-2', 'ISGaussRifle'),
        ],
      };
      expect(bloated.totalWeight).toBe(24);
      expect(handler.calculateWeight(bloated)).toBe(54);

      const validation = handler.validate(bloated);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Total weight (54.00t) exceeds tonnage (25t)',
      );
    });

    it('recomputes mass on engine swaps, ICE power amps + heat sinks, chin turret weapons/armor, SuperHeavy rotor structure, and transporters', () => {
      const base = createScratchVTOL();
      expect(handler.calculateWeight(base)).toBe(16);
      expect(handler.validate(base)).toMatchObject({
        isValid: true,
        errors: [],
      });

      // Switch to XL Fusion (code 2): engine drops 5.5 -> 3.0 (-2.5 t) -> 13.5 t
      expect(handler.calculateWeight({ ...base, engineType: 2 })).toBe(13.5);

      // Switch to ICE (code 1) + Medium Laser (1 t, 3 heat):
      // engine 7.0 (+1.5) + laser 1.0 + power amp 0.5 + 3 heat sinks 3.0 = 22.0 t
      const iceLaser: IVTOL = {
        ...base,
        engineType: 1,
        equipment: [makeMount('ml-1', 'Medium Laser')],
      };
      expect(handler.calculateWeight(iceLaser)).toBe(22);
      expect(handler.validate(iceLaser).isValid).toBe(true);

      // Install chin turret with 5 t ISLargeLaser (20% of 25 t — no 10% tonnage cap):
      // +5.0 t weapon + 0.5 t chin mechanism = 21.5 t (8 heat <= 10 free Fusion sinks)
      const chinArmed: IVTOL = {
        ...base,
        chinTurret: { type: TurretType.CHIN, rotationArc: 180 },
        equipment: [makeMount('chin-ll', 'ISLargeLaser', VTOLLocation.TURRET)],
      };
      expect(handler.calculateWeight(chinArmed)).toBe(21.5);
      expect(handler.validate(chinArmed).isValid).toBe(true);

      // Add chin turret armor on a previously 5-slot VTOL without updating structureLocations:
      // 64 + 16 = 80 pts = 5.0 t (+1.0 t) -> 17.0 t
      const addedChinArmor: IVTOL = {
        ...base,
        chinTurret: { type: TurretType.CHIN, rotationArc: 180 },
        armorByLocation: {
          ...base.armorByLocation,
          [VTOLLocation.TURRET]: 16,
        },
      };
      expect(handler.calculateWeight(addedChinArmor)).toBe(17);

      // SuperHeavy VTOL (> 30 t, VTOL.java:729-731 / TestTank.java:87-96):
      // 35 t VTOL doubles Standard structure: 7.0 t + controls 2.0 + lift 3.5 + engine 5.5 + armor 4.0 = 22.0 t
      const superHeavy = createScratchVTOL({
        tonnage: 35,
        totalWeight: 22,
        remainingTonnage: 13,
      });
      expect(handler.calculateWeight(superHeavy)).toBe(22);
      expect(handler.validate(superHeavy).isValid).toBe(true);

      // Overloaded cargo bay triggers overweight error even with stale totalWeight 16 t
      const overloadedCargo: IVTOL = {
        ...base,
        transporters: ['cargobay:10.0:1:1::-1:0'],
      };
      expect(handler.calculateWeight(overloadedCargo)).toBe(26);
      expect(handler.validate(overloadedCargo).errors).toContain(
        'Total weight (26.00t) exceeds tonnage (25t)',
      );
    });

    it('preserves VTOL controls rule (never drops controls) and Omni chin-only allowance rule', () => {
      const base = createScratchVTOL();
      // Even if a caller attaches hasNoControlSystems, BLKVTOLFile never reads it -> controls stay 1.5 t
      const withTankTag = {
        ...base,
        hasNoControlSystems: true,
      } as unknown as IVTOL;
      expect(handler.calculateWeight(withTankTag)).toBe(16);

      // Native BLK parse with <hasNoControlSystems> still retains controls
      const withBlkTag = parseVtolFromBlk(
        `${PINNED_STOCK_VTOLS[1].blk}\n<hasNoControlSystems>\n1\n</hasNoControlSystems>\n`,
      );
      expect(handler.calculateWeight(withBlkTag)).toBe(5);

      // Omni chin allowance overrides turret weight and rejects overweight; secondary allowance is ignored on VTOL
      const omniVtol = createScratchVTOL({
        isOmni: true,
        baseChassisTurretWeight: 2,
        baseChassisSecondaryTurretWeight: 5,
      });
      expect(handler.calculateWeight(omniVtol)).toBe(18);

      const omniOverweight = createScratchVTOL({
        isOmni: true,
        baseChassisTurretWeight: 10,
      });
      expect(handler.calculateWeight(omniOverweight)).toBe(26);
      expect(handler.validate(omniOverweight).errors).toContain(
        'Total weight (26.00t) exceeds tonnage (25t)',
      );
    });
  });

  describe('explicit budget semantics (armor allocation vs totalArmorPoints, and explicit totalWeight)', () => {
    it('never under-charges when armorByLocation exceeds stale totalArmorPoints', () => {
      const base = createScratchVTOL();
      const bumpedArmor: IVTOL = {
        ...base,
        armorByLocation: {
          ...base.armorByLocation,
          [VTOLLocation.FRONT]: 260,
        },
        // totalArmorPoints left stale at 64, totalWeight left stale at 16
      };
      // 260 + 14 + 14 + 14 + 2 = 304 pts = 19.0 t (+15.0 t -> 31.0 t > 25 t)
      expect(handler.calculateWeight(bumpedArmor)).toBe(31);
      const validation = handler.validate(bumpedArmor);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Total weight (31.00t) exceeds tonnage (25t)',
      );
    });

    it('preserves explicit armor budget when totalArmorPoints exceeds allocated armorByLocation', () => {
      const base = createScratchVTOL({ totalArmorPoints: 160 });
      // 160 pts = 10.0 t (+6.0 t over 4.0 t) -> 22.0 t
      expect(handler.calculateWeight(base)).toBe(22);
    });

    it('drops armor weight to 0 t when both armorByLocation and totalArmorPoints are cleared', () => {
      const base = createScratchVTOL({
        armor: [0, 0, 0, 0, 0],
        armorByLocation: {
          [VTOLLocation.FRONT]: 0,
          [VTOLLocation.RIGHT]: 0,
          [VTOLLocation.LEFT]: 0,
          [VTOLLocation.REAR]: 0,
          [VTOLLocation.ROTOR]: 0,
          [VTOLLocation.TURRET]: 0,
          [VTOLLocation.BODY]: 0,
        },
        totalArmorPoints: 0,
      });
      expect(handler.calculateWeight(base)).toBe(12);
    });

    it('still rejects an explicit overweight unit.totalWeight budget even when components weigh less', () => {
      const explicitOver = createScratchVTOL({ totalWeight: 26 });
      expect(handler.calculateWeight(explicitOver)).toBe(16);
      const validation = handler.validate(explicitOver);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toEqual([
        'Total weight (26.00t) exceeds tonnage (25t)',
      ]);
    });
  });

  describe('missing or invalid terms fail honestly', () => {
    it('throws on unresolved equipment mount in calculateWeight without fabricating Total weight in validate', () => {
      const unresolved = createScratchVTOL({
        equipment: [makeMount('bad-1', 'Unresolved source mount')],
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
      ['unsupported MAGLEV engineType 9', { engineType: 9 }],
      ['invalid installed engineRating 0', { engineRating: 0 }],
      ['out-of-table engineRating 505', { engineRating: 505 }],
      ['NaN engineRating', { engineRating: Number.NaN }],
      [
        'missing movement',
        { movement: undefined as unknown as IVTOL['movement'] },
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
            [VTOLLocation.FRONT]: -1,
            [VTOLLocation.RIGHT]: 14,
            [VTOLLocation.LEFT]: 14,
            [VTOLLocation.REAR]: 14,
            [VTOLLocation.ROTOR]: 2,
            [VTOLLocation.TURRET]: 0,
            [VTOLLocation.BODY]: 0,
          },
        },
      ],
      [
        'empty structureLocations',
        { structureLocations: [] as readonly string[] },
      ],
      ['armorSourceError', { armorSourceError: 'Invalid patchwork armor tag' }],
      [
        'non-Chin DUAL chinTurret',
        { chinTurret: { type: TurretType.DUAL, rotationArc: 360 } },
      ],
      [
        'non-Chin SINGLE chinTurret',
        { chinTurret: { type: TurretType.SINGLE, rotationArc: 360 } },
      ],
      [
        'non-array equipment',
        { equipment: null as unknown as IVTOL['equipment'] },
      ],
      ['malformed transporter', { transporters: ['cargobay:notanumber:1:1'] }],
      ['unresolved transporter', { transporters: ['mysterybay:5:1:1'] }],
      [
        'non-finite Omni chin allowance',
        { isOmni: true, baseChassisTurretWeight: Number.NaN },
      ],
    ])(
      'fails honestly in both calculateWeight and validate for %s',
      (_label, patch) => {
        const broken = createScratchVTOL(patch);
        expect(() => handler.calculateWeight(broken)).toThrow(
          /weight is incomplete/i,
        );
        const validation = handler.validate(broken);
        expect(validation.isValid).toBe(false);
        expect(validation.errors.length).toBeGreaterThan(0);
      },
    );

    it('reports armorLayoutError once via source rules without double-reporting', () => {
      const brokenArmor = createScratchVTOL({
        armorLayoutError:
          'Incorrect armor array length (3 values): MegaMek refuses to load it',
      });
      expect(() => handler.calculateWeight(brokenArmor)).toThrow(
        /Incorrect armor array length/i,
      );
      const validation = handler.validate(brokenArmor);
      expect(validation.isValid).toBe(false);
      expect(
        validation.errors.filter((e) => e.includes('Incorrect armor array')),
      ).toHaveLength(1);
    });
  });

  describe('nonstandard subclasses, structure defaults, Mixed tech, and family guards', () => {
    it.each([undefined, 0, -1])(
      'treats Standard/unknown internalStructureType %s identically',
      (internalStructureType) => {
        const vtol = createScratchVTOL({ internalStructureType });
        expect(handler.calculateWeight(vtol)).toBe(16);
      },
    );

    it.each([
      [
        'Endo Steel structure (internalStructureType: 1)',
        { internalStructureType: 1 },
      ],
      [
        'Composite structure (internalStructureType: 5)',
        { internalStructureType: 5 },
      ],
      [
        'null internalStructureType',
        { internalStructureType: null as unknown as number },
      ],
      ['Patchwork armor (armorType: 7)', { armorType: 7 }],
      ['Support BAR armor (armorType: 46)', { armorType: 46 }],
    ])('refuses to approximate %s in calculateWeight', (_label, patch) => {
      const nonstandard = createScratchVTOL(patch);
      expect(() => handler.calculateWeight(nonstandard)).toThrow(
        /weight is incomplete/i,
      );
    });

    // BLKFile.java:704-735 and BLKVTOLFile.java:94-102 (48fcb2f64).
    // The unit retains a binary chassis side even with a mixed technology header.
    it('uses the mixed chassis side unless the armor has an explicit technology level', () => {
      const mixed = createScratchVTOL({
        techBase: TechBase.INNER_SPHERE,
        sourceTechnology: {
          chassisTechBase: TechBase.INNER_SPHERE,
          rulesLevel: RulesLevel.STANDARD,
          isMixedTech: true,
        },
        armorType: 1,
        armorTechLevel: undefined,
      });
      // IS FF (17.92 pts/t): 64 pts -> 4.0 t -> 16.0 t
      expect(handler.calculateWeight(mixed)).toBe(16);
      expect(handler.validate(mixed).isValid).toBe(true);

      // Explicit Clan armorTechLevel (6) resolves Clan FF (19.2 pts/t: 64 pts -> 3.5 t) -> 15.5 t
      const explicitClan = { ...mixed, armorTechLevel: 6, totalWeight: 15.5 };
      expect(handler.calculateWeight(explicitClan)).toBe(15.5);
      expect(handler.validate(explicitClan).isValid).toBe(true);
    });

    it('refuses missing or non-binary techBase even if an armor technology level is supplied', () => {
      const mixedEnum = createScratchVTOL({
        armorType: 1,
        armorTechLevel: 6,
      });
      Reflect.set(mixedEnum, 'techBase', 'Mixed');
      expect(() => handler.calculateWeight(mixedEnum)).toThrow(
        /invalid techBase/i,
      );
      expect(handler.validate(mixedEnum).isValid).toBe(false);

      const missing = createScratchVTOL({ armorType: 1, armorTechLevel: 6 });
      Reflect.deleteProperty(missing, 'techBase');
      expect(() => handler.calculateWeight(missing)).toThrow(
        /invalid techBase/i,
      );
      expect(handler.validate(missing).isValid).toBe(false);
    });

    it('enforces strict family and motionType guards across VTOLUnitHandler and VehicleUnitHandler', () => {
      const nonVtolMotion = createScratchVTOL({
        motionType: GroundMotionType.HOVER as unknown as GroundMotionType.VTOL,
      });
      expect(() => handler.calculateWeight(nonVtolMotion)).toThrow(
        /weight is incomplete/i,
      );
      expect(handler.validate(nonVtolMotion).isValid).toBe(false);

      const wrongTypeInVtol = createScratchVTOL({
        unitType: UnitType.VEHICLE as unknown as UnitType.VTOL,
      });
      expect(() => handler.calculateWeight(wrongTypeInVtol)).toThrow(
        /weight is incomplete/i,
      );
      expect(handler.validate(wrongTypeInVtol).isValid).toBe(false);

      // Preserve VehicleUnitHandler family/motion guards when given VTOL
      const vtolPassedToVehicle = createScratchVTOL() as unknown as IVehicle;
      expect(() => vehicleHandler.calculateWeight(vtolPassedToVehicle)).toThrow(
        /weight is incomplete/i,
      );
      expect(vehicleHandler.validate(vtolPassedToVehicle).isValid).toBe(false);

      const vtolMotionInVehicle: IVehicle = {
        ...createScratchVTOL(),
        unitType: UnitType.VEHICLE,
        motionType: GroundMotionType.VTOL,
        armorByLocation: {
          [VehicleLocation.FRONT]: 20,
          [VehicleLocation.RIGHT]: 14,
          [VehicleLocation.LEFT]: 14,
          [VehicleLocation.REAR]: 14,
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
        internalStructureType: 0,
        isSuperheavy: false,
        hasEnvironmentalSealing: false,
        hasFlotationHull: false,
        isAmphibious: false,
        hasTrailerHitch: false,
        isTrailer: false,
      };
      expect(() => vehicleHandler.calculateWeight(vtolMotionInVehicle)).toThrow(
        /weight is incomplete/i,
      );
      expect(vehicleHandler.validate(vtolMotionInVehicle).isValid).toBe(false);
    });
  });
});
