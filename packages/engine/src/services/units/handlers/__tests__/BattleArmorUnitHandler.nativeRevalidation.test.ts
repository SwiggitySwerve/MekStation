/**
 * Native Battle Armor Revalidation Tests
 *
 * Proves source-vs-stored error separation and typed-vs-native authority when
 * `IBattleArmor.nativePersonnelConstruction` is replaced or repaired on a
 * parsed Battle Armor unit.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins`:
 * `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`,
 * `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `loaders/BLKBattleArmorFile.java:69-90,146-169`
 * - `verifier/TestBattleArmor.java:576-588,1033-1092,1293-1314`
 * - `verifier/TestEntity.java:137-163,1471-1554,1624-1638`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';

import {
  type BattleArmorUnitHandler,
  createBattleArmorHandler,
} from '../BattleArmorUnitHandler';
import personnelFixtures from './fixtures/personnel-validity.json';

const parser = new BlkParserService();
const UNKNOWN_TOKEN = 'ISUnknownFailedEquipProbe9999';
const SECOND_UNKNOWN_TOKEN = 'ISSecondUnknownFailedEquipProbe9999';

const CLEAN_ASSAULT_BLK = [
  '<UnitType>',
  'BattleArmor',
  '</UnitType>',
  '<Name>',
  'Clean Assault BA',
  '</Name>',
  '<Model>',
  'Test',
  '</Model>',
  '<year>',
  '3064',
  '</year>',
  '<type>',
  'IS Level 2',
  '</type>',
  '<chassis>',
  'biped',
  '</chassis>',
  '<motion_type>',
  'Leg',
  '</motion_type>',
  '<cruiseMP>',
  '1',
  '</cruiseMP>',
  '<jumpingMP>',
  '0',
  '</jumpingMP>',
  '<armor_type>',
  '28',
  '</armor_type>',
  '<armor>',
  '18',
  '</armor>',
  '<Trooper Count>',
  '4',
  '</Trooper Count>',
  '<weightclass>',
  '4',
  '</weightclass>',
  '<Squad Equipment>',
  '</Squad Equipment>',
].join('\n');

function fixtureContent(fragment: string): string {
  const row = personnelFixtures.rows.find((r) => r.path.includes(fragment));
  if (!row) {
    throw new Error(`Missing committed personnel fixture: ${fragment}`);
  }
  return row.content;
}

function parseBlk(content: string): IBlkDocument {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${JSON.stringify(parsed.error)}`);
  }
  return parsed.data.document;
}

function parseBattleArmor(
  handler: BattleArmorUnitHandler,
  content: string,
): IBattleArmor {
  const result = handler.parse(parseBlk(content));
  if (!result.success) {
    throw new Error(`BA parse failed: ${JSON.stringify(result.error)}`);
  }
  return result.data.unit;
}

function deepClone<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = deepClone(v);
    }
    return out as T;
  }
  return value;
}

function appendTagLine(content: string, tagName: string, line: string): string {
  const closing = `</${tagName}>`;
  if (content.includes(closing)) {
    return content.replace(closing, `${line}\n${closing}`);
  }
  return `${content.trimEnd()}\n\n<${tagName}>\n${line}\n</${tagName}>\n`;
}

describe('BattleArmorUnitHandler nativePersonnelConstruction revalidation', () => {
  let handler: BattleArmorUnitHandler;
  let cleanAchileusText: string;

  beforeEach(() => {
    handler = createBattleArmorHandler();
    cleanAchileusText = fixtureContent('Achileus BA (Sqd 4) [David].blk');
  });

  describe('clean native replacement clears stale parsed errors', () => {
    it('repairs unknown slotless equipment when nativePersonnelConstruction is replaced with a clean document', () => {
      const broken = parseBattleArmor(
        handler,
        appendTagLine(cleanAchileusText, 'slotless_equipment', UNKNOWN_TOKEN),
      );
      expect(broken.isValid).toBe(false);
      expect(broken.failedEquipment).toEqual([UNKNOWN_TOKEN]);

      const repaired: IBattleArmor = {
        ...broken,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const validation = handler.validate(repaired);
      expect(validation.errors).toEqual([]);
      expect(validation.isValid).toBe(true);
      expect(handler.calculateWeight(repaired)).toBe(2.56);
    });

    it('repairs unknown located equipment (including stale NaN trooper mass) on clean native replacement', () => {
      const broken = parseBattleArmor(
        handler,
        appendTagLine(
          cleanAchileusText,
          'Squad Equipment',
          `${UNKNOWN_TOKEN}:Body`,
        ),
      );
      expect(broken.isValid).toBe(false);
      expect(Number.isNaN(broken.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(broken.totalWeight)).toBe(true);
      expect(broken.failedEquipment).toEqual([UNKNOWN_TOKEN]);

      const repaired: IBattleArmor = {
        ...broken,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const validation = handler.validate(repaired);
      expect(validation.errors).toEqual([]);
      expect(validation.isValid).toBe(true);
      expect(handler.calculateWeight(repaired)).toBe(2.56);
    });

    it('repairs overloaded trooper mass, unallocated criticals, intro-year, and excess armor on clean replacement', () => {
      // 1. Overweight Trooper 1 -> clean Achileus.
      const overloaded = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<Trooper 1 Equipment>',
          '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:200.0',
        ),
      );
      expect(overloaded.isValid).toBe(false);
      const repairedOverload: IBattleArmor = {
        ...overloaded,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(repairedOverload)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(repairedOverload)).toBe(2.56);

      // 2. Unallocated NIU -> allocated NIU:Body.
      const unallocatedText = fixtureContent('Clan Interface Armor (Sqd1).blk');
      const unallocated = parseBattleArmor(handler, unallocatedText);
      expect(unallocated.isValid).toBe(false);
      expect(unallocated.validationErrors.join('\n')).toContain(
        'Unallocated Equipment:',
      );
      const repairedNiu: IBattleArmor = {
        ...unallocated,
        nativePersonnelConstruction: parseBlk(
          unallocatedText.replace('BABattleMechNIU', 'BABattleMechNIU:Body'),
        ),
      };
      expect(handler.validate(repairedNiu)).toMatchObject({
        isValid: true,
        errors: [],
      });

      // 3. Water Elemental armor intro year 2842 -> 2858.
      const earlyWaterText = fixtureContent(
        'Water Elemental Mining Suit (Sqd4).blk',
      );
      const earlyWater = parseBattleArmor(handler, earlyWaterText);
      expect(earlyWater.isValid).toBe(false);
      expect(earlyWater.validationErrors.join('\n')).toContain(
        'BA Standard (Basic) armor has intro date of 2863',
      );
      const repairedWater: IBattleArmor = {
        ...earlyWater,
        nativePersonnelConstruction: parseBlk(
          earlyWaterText.replace(
            '<year>\n2842\n</year>',
            '<year>\n2858\n</year>',
          ),
        ),
      };
      expect(handler.validate(repairedWater)).toMatchObject({
        isValid: true,
        errors: [],
      });

      // 4. Excess armor points (9 > Light max 6) -> clean Achileus (6).
      const overArmored = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      expect(overArmored.isValid).toBe(false);
      const repairedArmor: IBattleArmor = {
        ...overArmored,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(repairedArmor)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(repairedArmor)).toBe(2.56);
    });

    it('updates derived class flags and clears optional native tags when replaced by a different valid BA class', () => {
      const achileus = parseBattleArmor(handler, cleanAchileusText);
      expect(achileus.canSwarm).toBe(true);
      expect(achileus.sourceArmorTech).toBe(3);

      const cleanAssaultBlk = [
        '<UnitType>',
        'BattleArmor',
        '</UnitType>',
        '<Name>',
        'Clean Assault BA',
        '</Name>',
        '<Model>',
        'Test',
        '</Model>',
        '<year>',
        '3064',
        '</year>',
        '<type>',
        'IS Level 2',
        '</type>',
        '<chassis>',
        'biped',
        '</chassis>',
        '<motion_type>',
        'Leg',
        '</motion_type>',
        '<cruiseMP>',
        '1',
        '</cruiseMP>',
        '<jumpingMP>',
        '0',
        '</jumpingMP>',
        '<armor_type>',
        '28',
        '</armor_type>',
        '<armor>',
        '18',
        '</armor>',
        '<Trooper Count>',
        '4',
        '</Trooper Count>',
        '<weightclass>',
        '4',
        '</weightclass>',
        '<Squad Equipment>',
        '</Squad Equipment>',
      ].join('\n');

      const replaced: IBattleArmor = {
        ...achileus,
        nativePersonnelConstruction: parseBlk(cleanAssaultBlk),
      };
      const validation = handler.validate(replaced);
      expect(validation.errors).toEqual([]);
      expect(validation.isValid).toBe(true);
    });
  });

  describe('genuine source regressions on replacement fail closed', () => {
    it('reports genuine failed-equipment, mass, critical, armor, and intro-year errors from replacement docs', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);
      expect(clean.isValid).toBe(true);

      // Unknown slotless -> only genuine failed-equipment error (no spurious suit-components error).
      const badSlotless = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          appendTagLine(cleanAchileusText, 'slotless_equipment', UNKNOWN_TOKEN),
        ),
      });
      expect(badSlotless.isValid).toBe(false);
      expect(badSlotless.errors).toEqual([
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      ]);

      // Unknown located -> both mass unavailable and failed-equipment errors, and calculateWeight throws.
      const badLocatedUnit: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: parseBlk(
          appendTagLine(
            cleanAchileusText,
            'Squad Equipment',
            `${UNKNOWN_TOKEN}:Body`,
          ),
        ),
      };
      const badLocated = handler.validate(badLocatedUnit);
      expect(badLocated.isValid).toBe(false);
      expect(
        badLocated.errors.some((e) =>
          e.startsWith('Construction weight unavailable:'),
        ),
      ).toBe(true);
      expect(badLocated.errors).toContain(
        `Equipment that Failed to Load: ${UNKNOWN_TOKEN}`,
      );
      expect(() => handler.calculateWeight(badLocatedUnit)).toThrow(
        /Construction weight unavailable:/,
      );

      // Excess armor in replacement doc.
      const badArmor = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          cleanAchileusText.replace(
            '<armor>\n6\n</armor>',
            '<armor>\n9\n</armor>',
          ),
        ),
      });
      expect(badArmor.isValid).toBe(false);
      expect(badArmor.errors).toContainEqual(
        expect.stringContaining('Armor per trooper (9) exceeds maximum (6)'),
      );

      // Unallocated NIU in replacement doc.
      const badNiu = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          fixtureContent('Clan Interface Armor (Sqd1).blk'),
        ),
      });
      expect(badNiu.isValid).toBe(false);
      expect(badNiu.errors.join('\n')).toContain('Unallocated Equipment:');

      // Early intro year in replacement doc.
      const badIntro = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          fixtureContent('Water Elemental Mining Suit (Sqd4).blk'),
        ),
      });
      expect(badIntro.isValid).toBe(false);
      expect(badIntro.errors.join('\n')).toContain(
        'BA Standard (Basic) armor has intro date of 2863',
      );
    });

    it('fails closed when replacement nativePersonnelConstruction has parse-stage errors or wrong unitType', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);

      // Negative turret size (BLKBattleArmorFile.java:146-156 uses "<Type>:<size>").
      const negativeTurret = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          `${cleanAchileusText}\n<Turret>\nStandard:-1\n</Turret>\n`,
        ),
      });
      expect(negativeTurret.isValid).toBe(false);
      expect(negativeTurret.errors.join('\n')).toContain(
        'Invalid negative BattleArmor Turret size (-1)',
      );

      // Unexpected clan_exo_without_harjel on IS non-exoskeleton.
      const badHarjel = handler.validate({
        ...clean,
        nativePersonnelConstruction: parseBlk(
          `${cleanAchileusText}\n<clan_exo_without_harjel>\ntrue\n</clan_exo_without_harjel>\n`,
        ),
      });
      expect(badHarjel.isValid).toBe(false);
      expect(badHarjel.errors.join('\n')).toContain(
        'Unexpected Clan exo without HarJel',
      );

      // Unsupported technology header (Mixed Unofficial).
      const badTechUnit: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: parseBlk(
          cleanAchileusText.replace(
            '<type>\nIS Level 2\n</type>',
            '<type>\nMixed (IS Chassis) Unofficial\n</type>',
          ),
        ),
      };
      const badTech = handler.validate(badTechUnit);
      expect(badTech.isValid).toBe(false);
      expect(badTech.errors.join('\n')).toContain(
        'Unsupported BLK rules level Unofficial',
      );
      expect(() => handler.calculateWeight(badTechUnit)).toThrow(
        /Construction weight unavailable:/,
      );

      // A foreign document is rejected before the other family's mass rules run.
      const foreign = [
        '<UnitType>',
        'Infantry',
        '</UnitType>',
        '<Name>',
        'Wrong family',
        '</Name>',
        '<year>',
        '3050',
        '</year>',
        '<type>',
        'IS Level 2',
        '</type>',
        '<motion_type>',
        'Leg',
        '</motion_type>',
        '<squad_size>',
        '5',
        '</squad_size>',
        '<squadn>',
        '2',
        '</squadn>',
        '<Field Guns Equipment>',
        'NoSuchGun999',
        '</Field Guns Equipment>',
      ].join('\n');
      const invalidForeign = {
        ...clean,
        nativePersonnelConstruction: parseBlk(foreign),
      };
      expect(handler.validate(invalidForeign).errors).toEqual([
        'Handler Battle Armor cannot handle unit type Infantry',
      ]);
      expect(() => handler.calculateBV(invalidForeign)).toThrow(
        /cannot handle unit type Infantry/,
      );
      expect(handler.serialize(invalidForeign).success).toBe(false);

      // Wrong UnitType (Infantry or Tank) cannot validate as BattleArmor.
      const wrongTypeUnit: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: parseBlk(
          fixtureContent('Clan Anti-Infantry Clan Jade Falcon Police.blk'),
        ),
      };
      const wrongType = handler.validate(wrongTypeUnit);
      expect(wrongType.isValid).toBe(false);
      expect(wrongType.errors.join('\n')).toContain(
        'Handler Battle Armor cannot handle unit type Infantry',
      );
      expect(() => handler.calculateWeight(wrongTypeUnit)).toThrow(
        /Construction weight unavailable:.*cannot handle unit type Infantry/,
      );
    });
  });

  describe('typed authority and unrelated error preservation', () => {
    it('preserves unrelated typed errors even when nativePersonnelConstruction is repaired', () => {
      const broken = parseBattleArmor(
        handler,
        appendTagLine(cleanAchileusText, 'slotless_equipment', UNKNOWN_TOKEN),
      );
      const cleanDoc = parseBlk(cleanAchileusText);

      // Direct failedEquipment override.
      const withDirectFailed = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        failedEquipment: ['ISDirectOverride9999'],
      });
      expect(withDirectFailed.isValid).toBe(false);
      expect(withDirectFailed.errors).toEqual([
        'Equipment that Failed to Load: ISDirectOverride9999',
      ]);

      // Empty chassis name override.
      const withEmptyChassis = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        metadata: { ...broken.metadata, chassis: '' },
      });
      expect(withEmptyChassis.isValid).toBe(false);
      expect(withEmptyChassis.errors).toContain('Chassis name is required');

      // Invalid squadSize override.
      const withBadSquad = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        squadSize: 7,
      });
      expect(withBadSquad.isValid).toBe(false);
      expect(withBadSquad.errors).toContain(
        'Battle Armor squad size must be between 1 and 6',
      );

      // Overweight weightPerTrooper override.
      const withOverweight = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        weightPerTrooper: 2000,
      });
      expect(withOverweight.isValid).toBe(false);
      expect(
        withOverweight.errors.some(
          (e) => e.includes('2000 kg') && e.includes('750 kg'),
        ),
      ).toBe(true);

      // Excess armorPerTrooper override.
      const withBadArmor = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        armorPerTrooper: 9,
      });
      expect(withBadArmor.isValid).toBe(false);
      expect(withBadArmor.errors).toContainEqual(
        expect.stringContaining('Armor per trooper (9) exceeds maximum (6)'),
      );

      // Explicit typed equipment edit alongside native repair stays rejected.
      const withEditedEquipment = handler.validate({
        ...broken,
        nativePersonnelConstruction: cleanDoc,
        equipment: [
          ...broken.equipment,
          {
            id: 'added-mount',
            equipmentId: 'Mission Equipment Storage:Body:SIZE:50.0',
            unitLocation: 'Trooper 1',
            name: 'Mission Equipment Storage:Body:SIZE:50.0',
            location: BattleArmorLocation.BODY,
            isAPMount: false,
            isTurretMounted: false,
            isModular: false,
          },
        ],
      });
      expect(withEditedEquipment.isValid).toBe(false);
      expect(withEditedEquipment.errors).toContainEqual(
        expect.stringMatching(/Construction weight unavailable:.*per-trooper/i),
      );
    });

    it('preserves typed authority when nativePersonnelConstruction is unchanged and fails closed for synthetic units lacking provenance', () => {
      const achileus = parseBattleArmor(handler, cleanAchileusText);

      // Typed armor edit without replacing native doc fails closed.
      const editedArmor = handler.validate({
        ...achileus,
        armorPerTrooper: 5,
      });
      expect(editedArmor.isValid).toBe(false);
      expect(editedArmor.errors).toContainEqual(
        expect.stringMatching(
          /Construction weight unavailable:.*suit components/i,
        ),
      );

      // Genuinely synthetic / unparsed unit (no parse provenance) stays fail-closed
      // even when a valid native doc is attached over conflicting typed fields.
      const syntheticOverArmored: IBattleArmor = {
        ...achileus,
        metadata: { ...achileus.metadata },
        equipment: achileus.equipment.map((mount) => ({ ...mount })),
        movement: { ...achileus.movement },
        id: 'synthetic-ba-1',
        parsedBattleArmorSource: undefined,
        weightPerTrooper: 820,
        armorPerTrooper: 9,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const syntheticValidation = handler.validate(syntheticOverArmored);
      expect(syntheticValidation.isValid).toBe(false);
      expect(syntheticValidation.errors).toContainEqual(
        expect.stringMatching(/Armor per trooper \(9\) exceeds maximum \(6\)/),
      );
      expect(() => handler.calculateWeight(syntheticOverArmored)).toThrow(
        /Construction weight unavailable:.*suit components/i,
      );

      // Stripping parsedBattleArmorSource from a parsed broken unit also fails closed.
      const overArmored = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      const strippedProvenance: IBattleArmor = {
        ...overArmored,
        parsedBattleArmorSource: undefined,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(strippedProvenance).isValid).toBe(false);
      expect(() => handler.calculateWeight(strippedProvenance)).toThrow(
        /Construction weight unavailable:.*suit components/i,
      );
    });

    it('CE1/CE2: fails closed in validate, calculateWeight, calculateBV, and serialize on negative turret or missing Name replacement', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);

      // CE1: Negative <Turret> (BLKBattleArmorFile.java:146-156) must fail closed in ALL calculators.
      const negTurretDoc = parseBlk(
        `${cleanAchileusText}\n<Turret>\nStandard:-1\n</Turret>\n`,
      );
      const negTurretUnit: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: negTurretDoc,
      };
      const negTurretVal = handler.validate(negTurretUnit);
      expect(negTurretVal.isValid).toBe(false);
      expect(negTurretVal.errors.join('\n')).toContain(
        'Invalid negative BattleArmor Turret size (-1)',
      );
      expect(() => handler.calculateWeight(negTurretUnit)).toThrow(
        /Construction weight unavailable:.*Invalid negative BattleArmor Turret size \(-1\)/,
      );
      expect(() => handler.calculateBV(negTurretUnit)).toThrow(
        /Invalid negative BattleArmor Turret size \(-1\)/,
      );
      expect(handler.serialize(negTurretUnit).success).toBe(false);
    });

    it('CE2: fails closed in validate, calculateWeight, calculateBV, and serialize when replacement doc is missing Name', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);

      // Malformed <Turret> string emits no duplicate mass-fallback error alongside sourceErrors.
      const badTurretUnit: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: parseBlk(
          `${cleanAchileusText}\n<Turret>\nStandard:abc\n</Turret>\n`,
        ),
      };
      const badTurretVal = handler.validate(badTurretUnit);
      expect(badTurretVal.isValid).toBe(false);
      expect(
        badTurretVal.errors.filter((e) =>
          e.includes('Invalid BattleArmor Turret size'),
        ).length,
      ).toBe(2);
      expect(() => handler.calculateWeight(badTurretUnit)).toThrow(
        /Construction weight unavailable:.*Invalid BattleArmor Turret size/,
      );

      // CE2: Missing <Name> (BLKFile.java:141-143) must fail closed even with custom chassis or clone.
      const missingNameDoc: IBlkDocument = {
        ...parseBlk(cleanAchileusText),
        name: '',
      };
      const missingNameCustomChassis: IBattleArmor = {
        ...clean,
        metadata: { ...clean.metadata, chassis: 'Custom Override' },
        nativePersonnelConstruction: missingNameDoc,
      };
      const customVal = handler.validate(missingNameCustomChassis);
      expect(customVal.isValid).toBe(false);
      expect(customVal.errors).toContain(
        'Missing required field: name/chassis',
      );

      const missingNameCloned: IBattleArmor = {
        ...deepClone(clean),
        nativePersonnelConstruction: missingNameDoc,
      };
      const clonedVal = handler.validate(missingNameCloned);
      expect(clonedVal.isValid).toBe(false);
      expect(clonedVal.errors).toContain(
        'Missing required field: name/chassis',
      );

      expect(() => handler.calculateWeight(missingNameCustomChassis)).toThrow(
        /Construction weight unavailable:.*Missing required field: name\/chassis/,
      );
      expect(() => handler.calculateBV(missingNameCustomChassis)).toThrow(
        /Missing required field: name\/chassis/,
      );
      expect(handler.serialize(missingNameCustomChassis).success).toBe(false);
    });

    it('CE3: repairs cold/cloned (deep clone & JSON round-trip), multi-spread, re-keyed mount IDs, and mutated-in-place sources', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);
      const cleanBV = handler.calculateBV(clean);
      const cleanDoc = parseBlk(cleanAchileusText);

      // Over-armored (9 -> 6): deep clone, JSON round-trip, and multi-spread.
      const overArmored = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      expect(overArmored.isValid).toBe(false);

      const variants: readonly IBattleArmor[] = [
        {
          ...deepClone(overArmored),
          nativePersonnelConstruction: parseBlk(cleanAchileusText),
        },
        {
          ...(JSON.parse(JSON.stringify(overArmored)) as IBattleArmor),
          nativePersonnelConstruction: parseBlk(cleanAchileusText),
        },
        {
          ...overArmored,
          id: 'session-local-unit-id-99',
          equipment: overArmored.equipment.map((m, idx) => ({
            ...m,
            id: `session-local-mount-${idx}`,
          })),
          movement: { ...overArmored.movement },
          metadata: { ...overArmored.metadata },
          nativePersonnelConstruction: parseBlk(cleanAchileusText),
        },
      ];
      for (const repaired of variants) {
        expect(handler.validate(repaired)).toMatchObject({
          isValid: true,
          errors: [],
        });
        expect(handler.calculateWeight(repaired)).toBe(2.56);
        expect(handler.calculateBV(repaired)).toBe(cleanBV);
      }

      // Cloned unit with a conflicting typed edit still fails closed (never trusts raw doc over typed edit).
      const clonedWithTypedEdit: IBattleArmor = {
        ...(JSON.parse(JSON.stringify(overArmored)) as IBattleArmor),
        armorPerTrooper: 5,
        nativePersonnelConstruction: cleanDoc,
      };
      const editedVal = handler.validate(clonedWithTypedEdit);
      expect(editedVal.isValid).toBe(false);
      expect(editedVal.errors).toContainEqual(
        expect.stringMatching(
          /Construction weight unavailable:.*suit components/i,
        ),
      );
      expect(handler.calculateBV(clonedWithTypedEdit)).not.toBe(cleanBV);

      // Broken located mount (weightPerTrooper: NaN -> null in JSON) + failedEquipment across clones.
      const brokenLocated = parseBattleArmor(
        handler,
        appendTagLine(
          cleanAchileusText,
          'Squad Equipment',
          `${UNKNOWN_TOKEN}:Body`,
        ),
      );
      expect(Number.isNaN(brokenLocated.weightPerTrooper)).toBe(true);

      const structuredClonedLocated: IBattleArmor = {
        ...deepClone(brokenLocated),
        id: 'session-local-broken-located',
        equipment: brokenLocated.equipment.map((m, idx) => ({
          ...m,
          id: `session-local-located-mount-${idx}`,
        })),
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(structuredClonedLocated)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(structuredClonedLocated)).toBe(2.56);

      const jsonLocated = JSON.parse(
        JSON.stringify(brokenLocated),
      ) as IBattleArmor;
      expect(jsonLocated.weightPerTrooper).toBeNull();
      const jsonClonedLocated: IBattleArmor = {
        ...jsonLocated,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(jsonClonedLocated)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(jsonClonedLocated)).toBe(2.56);
      expect(handler.calculateBV(jsonClonedLocated)).toBe(cleanBV);

      // Cloned broken unit replaced with a DIFFERENT broken doc reports only the new failed equipment.
      const jsonReplacedBroken: IBattleArmor = {
        ...(JSON.parse(JSON.stringify(brokenLocated)) as IBattleArmor),
        nativePersonnelConstruction: parseBlk(
          appendTagLine(
            cleanAchileusText,
            'slotless_equipment',
            SECOND_UNKNOWN_TOKEN,
          ),
        ),
      };
      const replacedBrokenVal = handler.validate(jsonReplacedBroken);
      expect(replacedBrokenVal.isValid).toBe(false);
      expect(replacedBrokenVal.errors).toEqual([
        `Equipment that Failed to Load: ${SECOND_UNKNOWN_TOKEN}`,
      ]);

      // In-place mutation of nativePersonnelConstruction is detected because provenance is deep-copied.
      const mutableOverArmored = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      (mutableOverArmored.nativePersonnelConstruction!.armor as number[])[0] =
        6;
      expect(handler.validate(mutableOverArmored)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(mutableOverArmored)).toBe(2.56);
    });

    it('CE4: sharing movement or metadata references across parsed BA units cannot cause a false pass', () => {
      const achileus = parseBattleArmor(handler, cleanAchileusText);
      const assault = parseBattleArmor(handler, CLEAN_ASSAULT_BLK);

      const invalidAssaultSharingMovement: IBattleArmor = {
        ...assault,
        equipment: [...assault.equipment],
        movement: achileus.movement,
        canSwarm: true,
        canMountOmni: true,
      };
      const val = handler.validate(invalidAssaultSharingMovement);
      expect(val.isValid).toBe(false);
      expect(val.errors).toContain(
        'Assault Battle Armor cannot perform swarm attacks',
      );
      expect(val.errors).toContain(
        'Assault Battle Armor cannot mount on OmniMechs',
      );
    });

    it('CE5: calculateBV and serialize reflect the same reconciled effective design and never emit internal provenance', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);
      const assault = parseBattleArmor(handler, CLEAN_ASSAULT_BLK);
      const overArmored = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      expect(handler.calculateBV(overArmored)).toBe(252);
      expect(handler.calculateBV(clean)).toBe(189);

      const repaired: IBattleArmor = {
        ...overArmored,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      expect(handler.validate(repaired).isValid).toBe(true);
      expect(handler.calculateWeight(repaired)).toBe(2.56);
      expect(handler.calculateBV(repaired)).toBe(189);

      // Replaced with Assault BA updates BV and serialized metadata, and never leaks provenance.
      const replacedWithAssault: IBattleArmor = {
        ...clean,
        nativePersonnelConstruction: parseBlk(CLEAN_ASSAULT_BLK),
      };
      expect(handler.calculateBV(replacedWithAssault)).toBe(
        handler.calculateBV(assault),
      );
      const serialized = handler.serialize(replacedWithAssault);
      expect(serialized.success).toBe(true);
      expect(serialized.data!.serialized.chassis).toBe('Clean Assault BA');
      expect(
        'parsedBattleArmorSource' in
          (serialized.data!.serialized as unknown as Record<string, unknown>),
      ).toBe(false);

      // Mixed typed override alongside native replacement: BV and validate reflect the typed override.
      const mixedOverride: IBattleArmor = {
        ...overArmored,
        armorPerTrooper: 4,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const expectedFourArmor = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n4\n</armor>',
        ),
      );
      expect(handler.calculateBV(mixedOverride)).toBe(
        handler.calculateBV(expectedFourArmor),
      );
      expect(handler.validate(mixedOverride).isValid).toBe(false);
    });

    it('CE6: reconciles headerlessBattleArmorConstruction replacements and native-to-headerless replacements', () => {
      const clean = parseBattleArmor(handler, cleanAchileusText);
      const headerlessOverArmoredDoc: IBlkDocument = {
        ...parseBlk(
          cleanAchileusText.replace(
            '<armor>\n6\n</armor>',
            '<armor>\n9\n</armor>',
          ),
        ),
        rawTags: {},
      };
      const headerlessCleanDoc: IBlkDocument = {
        ...parseBlk(cleanAchileusText),
        rawTags: {},
      };

      const parsedHeaderless = handler.parse(headerlessOverArmoredDoc);
      expect(parsedHeaderless.success).toBe(true);
      const repairedHeaderless: IBattleArmor = {
        ...parsedHeaderless.data!.unit,
        headerlessBattleArmorConstruction: headerlessCleanDoc,
      };
      expect(handler.validate(repairedHeaderless)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(repairedHeaderless)).toBe(2.56);
      expect(handler.calculateBV(repairedHeaderless)).toBe(
        handler.calculateBV(clean),
      );

      // Replacing nativePersonnelConstruction on a native BA with a headerless clean doc.
      const overArmoredNative = parseBattleArmor(
        handler,
        cleanAchileusText.replace(
          '<armor>\n6\n</armor>',
          '<armor>\n9\n</armor>',
        ),
      );
      const replacedWithHeaderless: IBattleArmor = {
        ...overArmoredNative,
        nativePersonnelConstruction: headerlessCleanDoc,
      };
      expect(handler.validate(replacedWithHeaderless)).toMatchObject({
        isValid: true,
        errors: [],
      });
      expect(handler.calculateWeight(replacedWithHeaderless)).toBe(2.56);
    });

    it('CE8: recomputes canAntiMech from merged unit when caller edits chassisType alongside native repair', () => {
      const broken = parseBattleArmor(
        handler,
        appendTagLine(cleanAchileusText, 'slotless_equipment', UNKNOWN_TOKEN),
      );
      expect(broken.canAntiMech).toBe(true);

      // Caller edits chassisType to QUAD while repairing native doc: Quad cannot make anti-Mek attacks,
      // and BV/validation must reflect the merged effective unit (not stale canAntiMech: true).
      const editedToQuad: IBattleArmor = {
        ...broken,
        chassisType: BattleArmorChassisType.QUAD,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const reconciledQuad = (
        handler as unknown as {
          constructionUnit: (u: IBattleArmor) => IBattleArmor;
        }
      ).constructionUnit(editedToQuad);
      expect(reconciledQuad.canAntiMech).toBe(false);
      const validation = handler.validate(editedToQuad);
      expect(validation.isValid).toBe(false);
      // Verify BV reflects Quad/no-anti-Mek rather than stale canAntiMech: true from origin.
      const directQuad: IBattleArmor = {
        ...parseBattleArmor(handler, cleanAchileusText),
        chassisType: BattleArmorChassisType.QUAD,
        canAntiMech: false,
      };
      expect(handler.calculateBV(editedToQuad)).toBe(
        handler.calculateBV(directQuad),
      );

      // Caller editing baWeightClass to ASSAULT while repairing Light doc stays rejected.
      const editedToAssault: IBattleArmor = {
        ...broken,
        baWeightClass: BattleArmorWeightClass.ASSAULT,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      };
      const assaultVal = handler.validate(editedToAssault);
      expect(assaultVal.isValid).toBe(false);
      expect(assaultVal.errors).toContain(
        'Assault Battle Armor cannot perform swarm attacks',
      );
    });

    it('fast-paths unchanged source documents without redundant reconciliation reads', () => {
      const cleanDoc = parseBlk(cleanAchileusText);
      const spy = jest.spyOn(
        handler as unknown as {
          readBattleArmorFields: (doc: IBlkDocument) => unknown;
        },
        'readBattleArmorFields',
      );

      const parsed = handler.parse(cleanDoc);
      expect(parsed.success).toBe(true);
      expect(spy).toHaveBeenCalledTimes(2);

      spy.mockClear();
      expect(handler.validate(parsed.data!.unit).isValid).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);

      spy.mockClear();
      expect(handler.calculateWeight(parsed.data!.unit)).toBe(2.56);
      expect(spy).toHaveBeenCalledTimes(1);

      spy.mockRestore();
    });

    it('preserves Assault BA restriction errors when overridden alongside native repair and detects in-place mount mutation', () => {
      const cleanAssaultBlk = [
        '<UnitType>',
        'BattleArmor',
        '</UnitType>',
        '<Name>',
        'Clean Assault BA',
        '</Name>',
        '<Model>',
        'Test',
        '</Model>',
        '<year>',
        '3064',
        '</year>',
        '<type>',
        'IS Level 2',
        '</type>',
        '<chassis>',
        'biped',
        '</chassis>',
        '<motion_type>',
        'Leg',
        '</motion_type>',
        '<cruiseMP>',
        '1',
        '</cruiseMP>',
        '<jumpingMP>',
        '0',
        '</jumpingMP>',
        '<armor_type>',
        '28',
        '</armor_type>',
        '<armor>',
        '18',
        '</armor>',
        '<Trooper Count>',
        '4',
        '</Trooper Count>',
        '<weightclass>',
        '4',
        '</weightclass>',
        '<Squad Equipment>',
        '</Squad Equipment>',
      ].join('\n');

      const brokenAssault = parseBattleArmor(
        handler,
        appendTagLine(cleanAssaultBlk, 'slotless_equipment', UNKNOWN_TOKEN),
      );
      expect(brokenAssault.canSwarm).toBe(false);
      expect(brokenAssault.canMountOmni).toBe(false);

      const assaultTypedOverride = handler.validate({
        ...brokenAssault,
        nativePersonnelConstruction: parseBlk(cleanAssaultBlk),
        canSwarm: true,
        canMountOmni: true,
      });
      expect(assaultTypedOverride.isValid).toBe(false);
      expect(assaultTypedOverride.errors).toContain(
        'Assault Battle Armor cannot perform swarm attacks',
      );
      expect(assaultTypedOverride.errors).toContain(
        'Assault Battle Armor cannot mount on OmniMechs',
      );

      // In-place equipment mount mutation is detected even alongside native replacement
      // because parse-time origin snapshots deep-clone mount fields.
      const brokenForMutation = parseBattleArmor(
        handler,
        appendTagLine(cleanAchileusText, 'slotless_equipment', UNKNOWN_TOKEN),
      );
      Object.assign(brokenForMutation.equipment[0], {
        equipmentId: 'UnresolvedInPlaceEdit:Body',
      });
      const mutatedResult = handler.validate({
        ...brokenForMutation,
        nativePersonnelConstruction: parseBlk(cleanAchileusText),
      });
      expect(mutatedResult.isValid).toBe(false);
      expect(mutatedResult.errors).toContainEqual(
        expect.stringMatching(
          /Construction weight unavailable:.*suit components/i,
        ),
      );
    });
  });
});
