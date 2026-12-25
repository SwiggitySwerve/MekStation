import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type {
  AdvancedAerospaceEquipmentTechResolver,
  IAdvancedAerospaceEquipmentTechFact,
} from '../advancedTechnology.types';
import type { Source } from '../sourceWeight';

import {
  advancedAerospaceTechnologyErrors,
  evaluateAdvancedAerospaceTechnology,
} from '../advancedTechnology';
import { isNativeAdvancedAerospaceSource } from '../advancedTechnologySource';

function makeNativeBlk(
  overrides: Partial<IBlkDocument> & {
    readonly unitType: string;
    readonly mappedUnitType: UnitType;
  },
): IBlkDocument {
  const rawTags: Record<string, string | string[]> = {
    UnitType: overrides.unitType,
    ...(overrides.rawTags ?? {}),
  };
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: overrides.unitType,
    mappedUnitType: overrides.mappedUnitType,
    name: overrides.name ?? 'Test Vessel',
    model: overrides.model ?? 'TV-1',
    year: overrides.year ?? 3055,
    type: overrides.type ?? 'IS Level 2',
    tonnage: overrides.tonnage ?? 200,
    armor: overrides.armor ?? [40, 40, 40, 40],
    equipmentByLocation: overrides.equipmentByLocation ?? {},
    rawTags,
    ...(overrides.originalBuildYear !== undefined
      ? { originalBuildYear: overrides.originalBuildYear }
      : {}),
    ...(overrides.armorType !== undefined
      ? { armorType: overrides.armorType }
      : {}),
    ...(overrides.armorTech !== undefined
      ? { armorTech: overrides.armorTech }
      : {}),
    ...(overrides.internalType !== undefined
      ? { internalType: overrides.internalType }
      : {}),
    ...(overrides.transporters !== undefined
      ? { transporters: overrides.transporters }
      : {}),
    ...(overrides.quirks !== undefined ? { quirks: overrides.quirks } : {}),
  };
}

/**
 * Minimal pinned MegaMek 48fcb2f64 ITechnology facts for test fixtures only
 * (never embedded in production code; tests exercise the typed dependency).
 */
const PINNED_TEST_FACTS: Readonly<
  Record<string, IAdvancedAerospaceEquipmentTechFact>
> = {
  ISERMediumLaser: {
    name: 'ER Medium Laser',
    isAmmo: false,
    techBase: 'IS',
    introIS: 3052,
    introClan: -1,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLERMediumLaser: {
    name: 'ER Medium Laser',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2817,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  ISERPPC: {
    name: 'ER PPC',
    isAmmo: false,
    techBase: 'IS',
    introIS: 2735,
    introClan: -1,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  ISMediumPulseLaser: {
    name: 'Medium Pulse Laser',
    isAmmo: false,
    techBase: 'IS',
    introIS: 2604,
    introClan: -1,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLMediumPulseLaser: {
    name: 'Medium Pulse Laser',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2820,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLERSmallLaser: {
    name: 'ER Small Laser',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2817,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  ISERLargeLaser: {
    name: 'ER Large Laser',
    isAmmo: false,
    techBase: 'IS',
    introIS: 2605,
    introClan: -1,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  ISSmallPulseLaser: {
    name: 'Small Pulse Laser',
    isAmmo: false,
    techBase: 'IS',
    introIS: 2604,
    introClan: -1,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLSmallPulseLaser: {
    name: 'Small Pulse Laser',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2820,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLHeavyMediumLaser: {
    name: 'Heavy Medium Laser',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 3057,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  CLArrowIV: {
    name: 'Arrow IV',
    isAmmo: false,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2844,
    minRulesLevelIS: 2,
    minRulesLevelClan: 2,
    minRulesLevelAny: 2,
  },
  'CLAMS Ammo': {
    name: 'AMS Ammo',
    isAmmo: true,
    techBase: 'CLAN',
    introIS: -1,
    introClan: 2819,
    minRulesLevelIS: 1,
    minRulesLevelClan: 1,
    minRulesLevelAny: 1,
  },
  'IS Ammo AC/10 Primitive': {
    name: 'Primitive Prototype Autocannon/10 Ammo',
    isAmmo: true,
    techBase: 'IS',
    introIS: 2445,
    introClan: -1,
    minRulesLevelIS: 3,
    minRulesLevelClan: 3,
    minRulesLevelAny: 3,
  },
  ISLookDownRadar: {
    name: 'Look-Down Radar',
    isAmmo: false,
    techBase: 'IS',
    introIS: 2560,
    introClan: -1,
    minRulesLevelIS: 2,
    minRulesLevelClan: 2,
    minRulesLevelAny: 2,
  },
  'Autocannon/10': {
    name: 'Autocannon/10',
    isAmmo: false,
    techBase: 'ALL',
    introIS: 2443,
    introClan: 2443,
    minRulesLevelIS: 0,
    minRulesLevelClan: 0,
    minRulesLevelAny: 0,
  },
  ISLongTom: {
    name: 'Long Tom Artillery',
    isAmmo: false,
    techBase: 'ALL',
    introIS: 2445,
    introClan: 2445,
    minRulesLevelIS: 2,
    minRulesLevelClan: 2,
    minRulesLevelAny: 2,
  },
  ISLongTomAmmo: {
    name: 'Long Tom Ammo',
    isAmmo: true,
    techBase: 'ALL',
    introIS: 2445,
    introClan: 2445,
    minRulesLevelIS: 2,
    minRulesLevelClan: 2,
    minRulesLevelAny: 2,
  },
};

const testEquipmentResolver: AdvancedAerospaceEquipmentTechResolver = (
  query,
) => {
  const fact = PINNED_TEST_FACTS[query.lookupToken];
  if (fact) return { status: 'resolved', fact };
  return {
    status: 'unavailable',
    reason: `No test fact for ${query.lookupToken}`,
  };
};

describe('advancedAerospaceTechnology evaluator (pinned MegaMek 48fcb2f64)', () => {
  describe('native vs projection and family applicability gates', () => {
    it('returns not-applicable for fighters and fixed-wing support', () => {
      const asf = makeNativeBlk({
        unitType: 'AeroSpaceFighter',
        mappedUnitType: UnitType.AEROSPACE,
      });
      const cf = makeNativeBlk({
        unitType: 'ConvFighter',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      });
      const fws = makeNativeBlk({
        unitType: 'FixedWingSupport',
        mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
      });

      expect(isNativeAdvancedAerospaceSource(asf)).toBe(false);
      expect(evaluateAdvancedAerospaceTechnology(asf).status).toBe(
        'not-applicable',
      );
      expect(evaluateAdvancedAerospaceTechnology(cf).status).toBe(
        'not-applicable',
      );
      expect(evaluateAdvancedAerospaceTechnology(fws).status).toBe(
        'not-applicable',
      );
    });

    it('distinguishes non-native catalog projections as unsupported (never valid)', () => {
      const projection: Source = {
        unitType: 'Dropship',
        tonnage: 1900,
        year: 3056,
        type: 'IS Level 2',
        armor: [100, 80, 80, 70],
        rawTags: {},
      };

      expect(isNativeAdvancedAerospaceSource(projection)).toBe(false);
      const res = evaluateAdvancedAerospaceTechnology(projection);
      expect(res.status).toBe('unsupported');
      if (res.status === 'unsupported') {
        expect(res.unsupportedReasons[0]).toMatch(/non-native/i);
      }
      expect(advancedAerospaceTechnologyErrors(projection)).toEqual([]);
    });

    it('rejects malformed scalar tags and unsupported types as unsupported', () => {
      const badType = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        type: 'Mixed',
      });
      expect(evaluateAdvancedAerospaceTechnology(badType).status).toBe(
        'unsupported',
      );

      const badArmorLevel = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        rawTags: { armor_tech_level: 'not-an-int' },
      });
      expect(evaluateAdvancedAerospaceTechnology(badArmorLevel).status).toBe(
        'unsupported',
      );

      const unknownStructure = makeNativeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        rawTags: { internal_type: '99' },
      });
      expect(evaluateAdvancedAerospaceTechnology(unknownStructure).status).toBe(
        'unsupported',
      );

      const nanGameYear = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
      });
      expect(
        evaluateAdvancedAerospaceTechnology(nanGameYear, {
          validationYear: Number.NaN,
        }).status,
      ).toBe('unsupported');
    });
  });

  describe('five discriminating behavioral designs across all 5 native subtypes', () => {
    it('SmallCraft (Dragonstar pattern): gameYear sentinels, margin=0 boundary, originalBuildYear, and legal negative control', () => {
      const mutated = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 3051,
        type: 'IS Level 2',
        armorType: 41,
        equipmentByLocation: {
          Nose: ['ISERMediumLaser', 'CLERMediumLaser'],
        },
        rawTags: {
          'Nose Equipment': ['ISERMediumLaser', 'CLERMediumLaser'],
        },
      });

      // Both non-positive gameYear sentinels (-1 and 0) fall back to unit year 3051 (< 3052) -> invalid
      for (const sentinel of [undefined, -1, 0]) {
        const res = evaluateAdvancedAerospaceTechnology(mutated, {
          validationYear: sentinel,
          resolveEquipmentTech: testEquipmentResolver,
        });
        expect(res.status).toBe('invalid');
        if (res.status === 'invalid') {
          expect(res.earliestTechDate).toBe(3052);
          expect(res.minimumRulesLevelOrdinal).toBe(1);
          expect(res.unitTechLevelOrdinal).toBe(1);
          expect(res.violations).toHaveLength(1);
          expect(res.violations[0].componentName).toBe('ER Medium Laser');
          expect(res.violations[0].kind).toBe('equipment');
          expect(res.violations[0].reason).toBe('tech-base');
          expect(res.errors[0]).toContain('(Clan TW)');
        }
      }

      // Exact margin-0 boundary: 3051 fails, 3052 passes via Stage 1 fast-path
      expect(
        evaluateAdvancedAerospaceTechnology(mutated, {
          validationYear: 3051,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      const passAt3052 = evaluateAdvancedAerospaceTechnology(mutated, {
        validationYear: 3052,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(passAt3052.status).toBe('valid');
      if (passAt3052.status === 'valid') {
        expect(passAt3052.fastPathBypassed).toBe(false);
      }

      // originalBuildYear override: 3051 fails, 3052 passes with gameYear=-1
      const orig3051 = makeNativeBlk({
        ...mutated,
        originalBuildYear: 3051,
        rawTags: { ...mutated.rawTags, originalBuildYear: '3051' },
      });
      const orig3052 = makeNativeBlk({
        ...mutated,
        originalBuildYear: 3052,
        rawTags: { ...mutated.rawTags, originalBuildYear: '3052' },
      });
      expect(
        evaluateAdvancedAerospaceTechnology(orig3051, {
          validationYear: -1,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      const origPass = evaluateAdvancedAerospaceTechnology(orig3052, {
        validationYear: -1,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(origPass.status).toBe('valid');
      if (origPass.status === 'valid') {
        expect(origPass.usedOriginalBuildYear).toBe(true);
        expect(origPass.validationYears).toEqual([3051, 3052]);
      }

      // Legal negative control: year 3051 < earliest 3052 with all-IS standard equipment -> Stage 2 passes!
      const negativeControl = makeNativeBlk({
        ...mutated,
        equipmentByLocation: { Nose: ['ISERMediumLaser'] },
        rawTags: { 'Nose Equipment': ['ISERMediumLaser'] },
      });
      const negRes = evaluateAdvancedAerospaceTechnology(negativeControl, {
        validationYear: 2000,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(negRes.status).toBe('valid');
      if (negRes.status === 'valid') {
        expect(negRes.fastPathBypassed).toBe(true);
        expect(negRes.errors).toEqual([]);
      }
    });

    it('DropShip (Leopard 3056 pattern): exact 2734/2735 gate, collar TA, and legal negative control', () => {
      const dsMut = makeNativeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        year: 2734,
        type: 'IS Level 2',
        tonnage: 1900,
        armorType: 41,
        rawTags: {
          'Nose Equipment': ['(B) ISERPPC', 'CLMediumPulseLaser'],
        },
      });
      expect(
        evaluateAdvancedAerospaceTechnology(dsMut, {
          validationYear: -1,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      expect(
        evaluateAdvancedAerospaceTechnology(dsMut, {
          validationYear: 0,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      expect(
        evaluateAdvancedAerospaceTechnology(dsMut, {
          validationYear: 2734,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      expect(
        evaluateAdvancedAerospaceTechnology(dsMut, {
          validationYear: 2735,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('valid');

      const dsNeg = makeNativeBlk({
        ...dsMut,
        rawTags: { 'Nose Equipment': ['(B) ISERPPC', 'ISMediumPulseLaser'] },
      });
      const neg = evaluateAdvancedAerospaceTechnology(dsNeg, {
        validationYear: -1,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(neg.status).toBe('valid');
      if (neg.status === 'valid') {
        expect(neg.earliestTechDate).toBe(2735);
        expect(neg.fastPathBypassed).toBe(true);
      }
    });

    it('JumpShip (Invader pattern): IS Level 3 2454/2455 armor-driven gate vs IS Level 2 non-rescue', () => {
      const jsMut = makeNativeBlk({
        unitType: 'Jumpship',
        mappedUnitType: UnitType.JUMPSHIP,
        year: 2454,
        type: 'IS Level 3',
        tonnage: 152000,
        armorType: 41,
        armor: [10, 10, 10, 10, 10, 10],
        rawTags: { 'Nose Equipment': ['CLERSmallLaser'] },
      });
      const at2454 = evaluateAdvancedAerospaceTechnology(jsMut, {
        validationYear: 2454,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(at2454.status).toBe('invalid');
      if (at2454.status === 'invalid') {
        expect(at2454.earliestTechDate).toBe(2455);
        expect(at2454.minimumRulesLevelOrdinal).toBe(2);
      }
      expect(
        evaluateAdvancedAerospaceTechnology(jsMut, {
          validationYear: 2455,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('valid');

      // Downgraded to IS Level 2 (eTL=1 < eRL=2): even gameYear=3150 CANNOT rescue!
      const jsL2 = makeNativeBlk({ ...jsMut, type: 'IS Level 2' });
      const resL2 = evaluateAdvancedAerospaceTechnology(jsL2, {
        validationYear: 3150,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(resL2.status).toBe('invalid');
      if (resL2.status === 'invalid') {
        expect(resL2.unitTechLevelOrdinal).toBe(1);
        expect(resL2.minimumRulesLevelOrdinal).toBe(2);
      }
    });

    it('WarShip (Carrack Clan Level 3 pattern): 2819/2820 gate with opposite IS weapon', () => {
      const wsMut = makeNativeBlk({
        unitType: 'Warship',
        mappedUnitType: UnitType.WARSHIP,
        year: 2819,
        type: 'Clan Level 3',
        tonnage: 290000,
        armorType: 19,
        armor: [100, 100, 100, 100, 100, 100],
        rawTags: {
          'Nose Equipment': ['CLMediumPulseLaser', 'ISERMediumLaser'],
        },
      });
      expect(
        evaluateAdvancedAerospaceTechnology(wsMut, {
          validationYear: -1,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      expect(
        evaluateAdvancedAerospaceTechnology(wsMut, {
          validationYear: 2819,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      const at2820 = evaluateAdvancedAerospaceTechnology(wsMut, {
        validationYear: 2820,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(at2820.status).toBe('valid');
      if (at2820.status === 'valid') {
        expect(at2820.earliestTechDate).toBe(2820);
      }
    });

    it('SpaceStation (Crucible pattern + modular >100k vs <=100k K-F adapter): 2604/2605 gate', () => {
      const ssMut = makeNativeBlk({
        unitType: 'SpaceStation',
        mappedUnitType: UnitType.SPACE_STATION,
        year: 2604,
        type: 'IS Level 3',
        tonnage: 50000,
        armorType: 41,
        armor: [10, 10, 10, 10, 10, 10],
        rawTags: {
          'Nose Equipment': ['ISERLargeLaser', 'CLSmallPulseLaser'],
        },
      });
      expect(
        evaluateAdvancedAerospaceTechnology(ssMut, {
          validationYear: 2604,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('invalid');
      expect(
        evaluateAdvancedAerospaceTechnology(ssMut, {
          validationYear: 2605,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('valid');

      // Modular SpaceStation chassis TAs (SpaceStation.java:80-104,129-135)
      const kfAdapter = makeNativeBlk({
        unitType: 'SpaceStation',
        mappedUnitType: UnitType.SPACE_STATION,
        year: 2600,
        type: 'IS Level 3',
        tonnage: 100000,
        armorType: 41,
        armor: [10, 10, 10, 10, 10, 10],
        rawTags: { modular: '1', internal_type: '-1' },
      });
      const modularLarge = makeNativeBlk({
        ...kfAdapter,
        tonnage: 100001,
      });
      const resKf = evaluateAdvancedAerospaceTechnology(kfAdapter);
      const resMod = evaluateAdvancedAerospaceTechnology(modularLarge);
      expect(resKf.status).toBe('valid');
      expect(resMod.status).toBe('valid');
      if (resKf.status === 'valid' && resMod.status === 'valid') {
        // IS Standard Aerospace armor is 2455 > KF adapter 2350; modular >100k is 2565 > 2455
        expect(resKf.earliestTechDate).toBe(2455);
        expect(resMod.earliestTechDate).toBe(2565);
      }
    });
  });

  describe('real canon edge cases and pinned Java subtleties', () => {
    it('Bus S-7AC.blk (zero-equipment Clan SmallCraft with IS armor_tech_level=1): fully proved without external resolver', () => {
      const bus = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        name: 'Bus',
        model: 'S-7AC',
        year: 2843,
        type: 'Clan Level 2',
        tonnage: 100,
        armorType: 41,
        rawTags: {
          armor_type: '41',
          armor_tech_level: '1',
        },
      });

      // Default gameYear=-1 (uses 2843 >= earliest 2425): valid via Stage 1 fast-path!
      const def = evaluateAdvancedAerospaceTechnology(bus);
      expect(def.status).toBe('valid');
      if (def.status === 'valid') {
        expect(def.earliestTechDate).toBe(2425);
        expect(def.fastPathBypassed).toBe(false);
        expect(def.minimumRulesLevelOrdinal).toBe(1);
      }

      // gameYear=2424 (< 2425): enters Stage 2 and rejects IS Standard Aerospace armor!
      const at2424 = evaluateAdvancedAerospaceTechnology(bus, {
        validationYear: 2424,
      });
      expect(at2424.status).toBe('invalid');
      if (at2424.status === 'invalid') {
        expect(at2424.violations).toHaveLength(1);
        expect(at2424.violations[0].kind).toBe('armor');
        expect(at2424.violations[0].reason).toBe('tech-base');
        expect(at2424.violations[0].componentName).toBe(
          'IS Standard Aerospace',
        );
        expect(at2424.errors[0]).toContain(
          'IS Standard Aerospace (IS TW non-box set)',
        );
      }

      // gameYear=2425: passes Stage 1 fast-path again!
      expect(
        evaluateAdvancedAerospaceTechnology(bus, { validationYear: 2425 })
          .status,
      ).toBe('valid');

      // originalBuildYear=2425 rescues gameYear=2424
      const busOrig = makeNativeBlk({
        ...bus,
        originalBuildYear: 2425,
        rawTags: { ...bus.rawTags, originalBuildYear: '2425' },
      });
      expect(
        evaluateAdvancedAerospaceTechnology(busOrig, { validationYear: 2424 })
          .status,
      ).toBe('valid');
    });

    it('normalizes ALL-tech-base armor for non-mixed Clan with IS armor_tech_level=1 (BLKFile.java:1965-1995)', () => {
      // Code 12 IS entry has TechBase.ALL -> normalizes to Clan Lamellor Ferro-Carbide (2595).
      const lamellor = makeNativeBlk({
        unitType: 'Warship',
        mappedUnitType: UnitType.WARSHIP,
        year: 2400,
        type: 'Clan Level 3',
        tonnage: 200000,
        armorType: 12,
        armor: [10, 10, 10, 10, 10, 10],
        rawTags: { armor_type: '12', armor_tech_level: '1' },
      });
      const resLam = evaluateAdvancedAerospaceTechnology(lamellor, {
        validationYear: 2000,
      });
      expect(resLam.status).toBe('valid');
      if (resLam.status === 'valid') {
        expect(resLam.earliestTechDate).toBe(2595);
      }

      // Code 1 (Ferro-Fibrous) IS entry has TechBase.ALL (Clan intro 2557), whereas
      // Clan entry has Clan intro 2815: normalizeAllTechBaseArmor MUST normalize to Clan (2815)!
      const ff = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2850,
        type: 'Clan Level 2',
        armorType: 1,
        rawTags: { armor_type: '1', armor_tech_level: '1' },
      });
      const resFf = evaluateAdvancedAerospaceTechnology(ff);
      expect(resFf.status).toBe('valid');
      if (resFf.status === 'valid') {
        expect(resFf.earliestTechDate).toBe(2815);
      }
    });

    it('Vulture (2312) primitive DropShip: collar TA drives earliest=2458 unless collartype=2; internal_type=-1 maps to TA_NONE', () => {
      const vultureStandardCollar = makeNativeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        year: 2312,
        type: 'IS Level 2',
        tonnage: 2000,
        armorType: 40,
        rawTags: { armor_type: '40', collartype: '0' },
      });
      const resCollar = evaluateAdvancedAerospaceTechnology(
        vultureStandardCollar,
      );
      expect(resCollar.status).toBe('valid');
      if (resCollar.status === 'valid') {
        expect(resCollar.earliestTechDate).toBe(2458);
        expect(resCollar.minimumRulesLevelOrdinal).toBe(2);
        expect(resCollar.fastPathBypassed).toBe(true);
      }

      const vultureNoBoomNoStruct = makeNativeBlk({
        ...vultureStandardCollar,
        rawTags: { armor_type: '40', collartype: '2', internal_type: '-1' },
      });
      const resNoBoom = evaluateAdvancedAerospaceTechnology(
        vultureNoBoomNoStruct,
      );
      expect(resNoBoom.status).toBe('valid');
      if (resNoBoom.status === 'valid') {
        // Without collar (2458) and with internal_type=-1 (TA_NONE), earliest drops to 2100 (primitive DS/armor/engine)!
        expect(resNoBoom.earliestTechDate).toBe(2100);
      }
    });

    it('Clan chassis approximate-date distinction (SmallCraft 2350 vs IS 2345, Dropship 2470 vs IS 2465)', () => {
      // With internal_type=-1 and armor_type=40 (IS-only, ignored on Clan earliest) we isolate chassis TA!
      const isSc = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2500,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: {
          armor_type: '41',
          armor_tech_level: '2',
          internal_type: '-1',
        },
      });
      const clanSc = makeNativeBlk({
        ...isSc,
        type: 'Clan Level 2',
        rawTags: {
          armor_type: '41',
          armor_tech_level: '1',
          internal_type: '-1',
        },
      });
      const resIs = evaluateAdvancedAerospaceTechnology(isSc);
      const resClan = evaluateAdvancedAerospaceTechnology(clanSc);
      expect(resIs.status).toBe('valid');
      expect(resClan.status).toBe('valid');
      if (resIs.status === 'valid' && resClan.status === 'valid') {
        expect(resIs.earliestTechDate).toBe(2345);
        expect(resClan.earliestTechDate).toBe(2350);
      }
    });

    it('Mixed-tech earliest quirk (CompositeTechLevel.java:241): Mixed IS chassis ignores Clan weapon date', () => {
      const mixed = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 3060,
        type: 'Mixed (IS Chassis)',
        armorType: 41,
        rawTags: {
          'Nose Equipment': ['ISERMediumLaser', 'CLHeavyMediumLaser'],
        },
      });
      const res = evaluateAdvancedAerospaceTechnology(mixed, {
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(res.status).toBe('valid');
      if (res.status === 'valid') {
        expect(res.earliestTechDate).toBe(3052);
        expect(res.caveats.some((c) => /mixed-tech/i.test(c))).toBe(true);
      }
    });

    it('Over-level AmmoType rejection & explicit ammoTechLevel override (TestEntity.java:1271-1287)', () => {
      const unitL2 = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 3060,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: { 'Nose Equipment': ['IS Ammo AC/10 Primitive'] },
      });
      const failL2 = evaluateAdvancedAerospaceTechnology(unitL2, {
        validationYear: 3150,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(failL2.status).toBe('invalid');
      if (failL2.status === 'invalid') {
        expect(failL2.violations[0].kind).toBe('ammo');
        expect(failL2.errors[0]).toContain('Ammo illegal');
      }

      // Same unit passes when ammoTechLevel is explicitly raised to IS Experimental (7)
      const passAmmoOverride = evaluateAdvancedAerospaceTechnology(unitL2, {
        validationYear: 3150,
        ammoTechLevel: 7,
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(passAmmoOverride.status).toBe('valid');

      // Same unit on IS Level 4 passes at default ammoTechLevel
      const unitL4 = makeNativeBlk({ ...unitL2, type: 'IS Level 4' });
      expect(
        evaluateAdvancedAerospaceTechnology(unitL4, {
          validationYear: 3150,
          resolveEquipmentTech: testEquipmentResolver,
        }).status,
      ).toBe('valid');
    });

    it('BLKDropshipFile LongTomIIICannon transporter injects ISLongTom + ISLongTomAmmo', () => {
      const fortress = makeNativeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        year: 3055,
        type: 'IS Level 2',
        tonnage: 6000,
        armorType: 41,
        transporters: ['LongTomIIICannon'],
        rawTags: { transporters: ['LongTomIIICannon'] },
      });
      // ISLongTomAmmo has minRL=ADVANCED (2) > IS Level 2 ammoRulesLevel (1)
      const res = evaluateAdvancedAerospaceTechnology(fortress, {
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(res.status).toBe('invalid');
      if (res.status === 'invalid') {
        expect(
          res.violations.some((v) => v.componentName === 'Long Tom Ammo'),
        ).toBe(true);
      }
    });

    it('EquipmentType.java:1653-1675 delegation: opposite-side non-common weapon stays blank in CompositeTechLevel, opposite-side Standard Ammo passes Stage 2, and Gaajian-style Advanced IS gear raises eRL without failing Stage 2', () => {
      // CLArrowIV (Clan Advanced, introIS=-1) on IS Level 2: blank in CompositeTechLevel -> eRL stays 1!
      const withClanAdv = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2400,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: { 'Nose Equipment': ['CLArrowIV'] },
      });
      const resAdv = evaluateAdvancedAerospaceTechnology(withClanAdv, {
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(resAdv.status).toBe('invalid');
      if (resAdv.status === 'invalid') {
        expect(resAdv.minimumRulesLevelOrdinal).toBe(1);
        expect(resAdv.violations[0].componentName).toBe('Arrow IV');
        expect(resAdv.violations[0].reason).toBe('rules-level-and-tech-base');
      }

      // CLAMS Ammo (Clan Standard ammo) on IS Level 2 with Stage 1 bypassed: legal under TestEntity.java:1271-1287!
      const withClanStdAmmo = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2400,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: { 'Nose Equipment': ['CLAMS Ammo:24'] },
      });
      const resAmmo = evaluateAdvancedAerospaceTechnology(withClanStdAmmo, {
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(resAmmo.status).toBe('valid');

      // Gaajian pattern: IS Level 2 DropShip mounting ISLookDownRadar (minRL=2) -> eTL=1 < eRL=2, Stage 2 passes!
      const gaajian = makeNativeBlk({
        unitType: 'Dropship',
        mappedUnitType: UnitType.DROPSHIP,
        year: 2485,
        type: 'IS Level 2',
        tonnage: 1800,
        armorType: 41,
        rawTags: { 'Hull Equipment': ['ISLookDownRadar'] },
      });
      const resGaajian = evaluateAdvancedAerospaceTechnology(gaajian, {
        resolveEquipmentTech: testEquipmentResolver,
      });
      expect(resGaajian.status).toBe('valid');
      if (resGaajian.status === 'valid') {
        expect(resGaajian.unitTechLevelOrdinal).toBe(1);
        expect(resGaajian.minimumRulesLevelOrdinal).toBe(2);
        expect(resGaajian.fastPathBypassed).toBe(true);
      }
    });

    // Entity.java:183-191,19205-19210, BLKFile.java:155-156,201-214 and
    // MekFileParser.java:210-215,817 at 48fcb2f64. A BLK cannot confer
    // official status on itself. Only recognized reasons count.
    it.each([
      ['no canon list', undefined, '123', ['INVALID_OR_OUTDATED_BUILD'], false],
      [
        'unknown name',
        ['Other TV-1'],
        '123',
        ['INVALID_OR_OUTDATED_BUILD'],
        false,
      ],
      [
        'wrong model',
        ['Test Vessel TV-2'],
        '123',
        ['INVALID_OR_OUTDATED_BUILD'],
        false,
      ],
      [
        'missing MUL id',
        ['Test Vessel TV-1'],
        undefined,
        ['UNIT_OVERWEIGHT'],
        false,
      ],
      [
        'negative MUL id',
        ['Test Vessel TV-1'],
        '-1',
        ['UNIT_OVERWEIGHT'],
        false,
      ],
      [
        'malformed MUL id',
        ['Test Vessel TV-1'],
        '1x',
        ['UNIT_OVERWEIGHT'],
        false,
      ],
      ['unknown reason', ['Test Vessel TV-1'], '123', ['custom'], false],
      ['wrong case', ['Test Vessel TV-1'], '123', ['unit_overweight'], false],
      [
        'verified canon exception',
        ['Test Vessel TV-1'],
        '0',
        ['other', 'UNIT_OVERWEIGHT'],
        true,
      ],
    ] as const)(
      'checks the source exception for %s',
      (_name, names, id, reasons, exempt) => {
        const source = makeNativeBlk({
          unitType: 'SmallCraft',
          mappedUnitType: UnitType.SMALL_CRAFT,
          year: 2424,
          type: 'Clan Level 2',
          armorType: 41,
          rawTags: {
            armor_tech_level: '1',
            ...(id === undefined ? {} : { 'mul id:': id }),
            invalidSourceBuildReasons: [...reasons],
            canon: 'true',
          },
        });
        const options = { canonUnitNames: names && new Set<string>(names) };
        const result = evaluateAdvancedAerospaceTechnology(source, options);
        expect(result.status).toBe('invalid');
        if (result.status !== 'invalid')
          throw new Error('Expected illegal armor');
        expect(result.violations).toHaveLength(1);
        expect(advancedAerospaceTechnologyErrors(source, options)).toEqual(
          exempt ? [] : result.errors,
        );
      },
    );

    it('retains the underlying violation for an illegal_design quirk', () => {
      const quirky = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2424,
        type: 'Clan Level 2',
        armorType: 41,
        quirks: ['illegal_design'],
        rawTags: {
          armor_type: '41',
          armor_tech_level: '1',
          quirks: ['illegal_design'],
        },
      });
      const res = evaluateAdvancedAerospaceTechnology(quirky);
      expect(res.status).toBe('invalid');
      if (res.status === 'invalid') {
        expect(res.exemptedByIllegalDesignQuirk).toBe(true);
        expect(res.violations).toHaveLength(1);
      }
      expect(advancedAerospaceTechnologyErrors(quirky)).toEqual([]);
    });
  });

  describe('typed dependency partial-coverage soundness (missing equipment facts)', () => {
    it('returns safe partial result (never valid, zero speculative errors) when equipment facts are missing and fast-path is indeterminate', () => {
      const armed = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 3060,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: { 'Nose Equipment': ['ISERMediumLaser'] },
      });

      // Without resolver: cannot prove valid, returns partial with coverage diagnostics
      const res = evaluateAdvancedAerospaceTechnology(armed);
      expect(res.status).toBe('partial');
      if (res.status === 'partial') {
        expect(res.coverage.totalMountCount).toBe(1);
        expect(res.coverage.resolvedMountCount).toBe(0);
        expect(res.coverage.unavailableMounts).toHaveLength(1);
        expect(res.coverage.unavailableMounts[0].lookupToken).toBe(
          'ISERMediumLaser',
        );
        expect(res.coverage.fastPathStatus).toBe('indeterminate');
        expect(res.violations).toEqual([]);
        expect(res.errors).toEqual([]);
      }
      expect(advancedAerospaceTechnologyErrors(armed)).toEqual([]);
    });

    it('confirms invariant armor/ammo violations in partial mode when Stage 1 fast-path is already provably bypassed', () => {
      const clanWithISArmorAndUnknownWeapon = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 2424,
        type: 'Clan Level 2',
        armorType: 41,
        rawTags: {
          armor_type: '41',
          armor_tech_level: '1',
          'Nose Equipment': ['UnknownFutureLaser'],
        },
      });

      // Known earliest (2425) > 2424 guarantees fast-path is bypassed regardless of unknown mount;
      // opposite-side armor illegality is invariant under any unknown mount!
      const res = evaluateAdvancedAerospaceTechnology(
        clanWithISArmorAndUnknownWeapon,
      );
      expect(res.status).toBe('partial');
      if (res.status === 'partial') {
        expect(res.coverage.fastPathStatus).toBe('bypassed-confirmed');
        expect(res.violations).toHaveLength(1);
        expect(res.violations[0].kind).toBe('armor');
        expect(res.errors).toHaveLength(1);
      }
      expect(
        advancedAerospaceTechnologyErrors(clanWithISArmorAndUnknownWeapon),
      ).toHaveLength(1);

      // At year 2843, fast-path is indeterminate because UnknownFutureLaser might have intro > 2843 -> zero speculative errors!
      const indeterminate = makeNativeBlk({
        ...clanWithISArmorAndUnknownWeapon,
        year: 2843,
      });
      const indRes = evaluateAdvancedAerospaceTechnology(indeterminate);
      expect(indRes.status).toBe('partial');
      if (indRes.status === 'partial') {
        expect(indRes.coverage.fastPathStatus).toBe('indeterminate');
        expect(indRes.violations).toEqual([]);
        expect(indRes.errors).toEqual([]);
      }
    });

    it('treats failed-equipment resolver status as unmounted (matching BLKFile addFailedEquipment)', () => {
      const unit = makeNativeBlk({
        unitType: 'SmallCraft',
        mappedUnitType: UnitType.SMALL_CRAFT,
        year: 3060,
        type: 'IS Level 2',
        armorType: 41,
        rawTags: { 'Nose Equipment': ['NonExistentWeapon'] },
      });
      const res = evaluateAdvancedAerospaceTechnology(unit, {
        resolveEquipmentTech: () => ({
          status: 'failed-equipment',
          reason: 'Not in EquipmentType',
        }),
      });
      expect(res.status).toBe('valid');
    });
  });
});
