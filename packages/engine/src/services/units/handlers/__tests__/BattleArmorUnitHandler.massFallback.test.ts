/**
 * BattleArmorUnitHandler Fallback Mass, Heterogeneous Squad, Edited Unit, and
 * WeightClass Truth Tests.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKBattleArmorFile.java:81-131` (required Trooper Count 1..6, weightclass 0..4,
 *     squad transport tonnage `t.setWeight(t.getSquadSize())`, chassis, motion, armor[1])
 *   - `BattleArmor.java:79-91,274-276,290-303,1200-1207` (Squad/Point vs Trooper N,
 *     per-trooper class cap, weight class)
 *   - `EntityWeightClass.java:48-52,77,438-440` (BA weight classes 0..4 & limits)
 *   - `TestBattleArmor.java:523-525,1033-1064,1176-1186,1293-1314` (squad class budget,
 *     per-trooper validation, per-trooper mounts, `calculateWeight(i)` & `calculateWeightExact`)
 *   - `TestEntity.java:1011-1020` (`round(weightExact, Ceil.KILO)`)
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { WeightClass } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  BattleArmorWeightClass,
  type IBattleArmor,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import { validateSquadSize } from '@/utils/construction/battlearmor/squad';

import {
  type BattleArmorUnitHandler,
  createBattleArmorHandler,
} from '../BattleArmorUnitHandler';
import {
  createAssaultBADocument,
  createHeavyBADocument,
  createLightBADocument,
  createMediumBADocument,
  createMinimalBADocument,
  createMockBlkDocument,
  createPALDocument,
  createUnusualSquadSizeDocument,
} from './BattleArmorUnitHandler.test-helpers';
import personnelFixtures from './fixtures/personnel-validity.json';

const blkParser = new BlkParserService();

function parseNativeBlk(content: string): IBlkDocument {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}

function getPinnedPersonnelBlk(fragment: string): string {
  const row = personnelFixtures.rows.find((r) => r.path.includes(fragment));
  if (!row) throw new Error(`Missing pinned fixture: ${fragment}`);
  return row.content;
}

function createHeterogeneousLightDoc(
  rawTags: Record<string, string | string[]> = {},
  trooper1StorageKg = 200,
): IBlkDocument {
  // IS Light biped Jump 3 (100 + 75 = 175 kg) + 6 pts IS Standard armor (300 kg) = 475 kg base.
  // Trooper 1 carries +200 kg Mission Equipment Storage -> 675 kg.
  // Squad actual mass: 475 * 3 + 675 = 2100 kg = 2.1 t (NOT 675 * 4 = 2.7 t).
  // Squad class budget: 750 * 4 = 3.0 t -> remainingTonnage = 0.9 t.
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'BattleArmor',
    mappedUnitType: UnitType.BATTLE_ARMOR,
    name: 'Heterogeneous Light BA',
    model: 'Test',
    year: 3064,
    type: 'IS Level 2',
    tonnage: 0,
    chassis: 'biped',
    motionType: 'Jump',
    trooperCount: 4,
    weightClass: 1,
    cruiseMP: 1,
    jumpingMP: 3,
    armorType: 28,
    armorTech: 1,
    armor: [6],
    equipmentByLocation: {
      Squad: [],
      'Trooper 1': [
        `Mission Equipment Storage:Body:SIZE:${trooper1StorageKg}.0`,
      ],
    },
    rawTags,
  };
}

describe('BattleArmorUnitHandler fallback mass, truth, and weight class', () => {
  let handler: BattleArmorUnitHandler;

  beforeEach(() => {
    handler = createBattleArmorHandler();
  });

  describe('non-native incomplete and unresolvable documents fail closed', () => {
    it('matches native refusal and keeps totalWeight/remainingTonnage NaN on incomplete non-native repro', () => {
      const incompleteDoc: IBlkDocument = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'BattleArmor',
        mappedUnitType: UnitType.BATTLE_ARMOR,
        name: 'Incomplete BA',
        model: 'Repro',
        year: 3050,
        type: 'Clan Level 2',
        tonnage: 0,
        armor: [10, 10, 10, 10],
        equipmentByLocation: {},
        rawTags: {},
      };

      const nonNative = handler.parse(incompleteDoc);
      const native = handler.parse({
        ...incompleteDoc,
        rawTags: { UnitType: 'BattleArmor' },
      });

      expect(nonNative.success).toBe(true);
      expect(native.success).toBe(true);

      const nonNativeUnit = nonNative.data!.unit;
      const nativeUnit = native.data!.unit;

      expect(Number.isNaN(nonNativeUnit.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(nonNativeUnit.totalWeight)).toBe(true);
      expect(Number.isNaN(nonNativeUnit.remainingTonnage)).toBe(true);
      expect(nonNativeUnit.isValid).toBe(false);

      expect(Number.isNaN(nativeUnit.totalWeight)).toBe(true);
      expect(Number.isNaN(nativeUnit.remainingTonnage)).toBe(true);

      expect(() => handler.calculateWeight(nonNativeUnit)).toThrow(
        /Construction weight unavailable:.*Trooper Count/i,
      );
      expect(() => handler.calculateWeight(nativeUnit)).toThrow(
        /Construction weight unavailable:.*Trooper Count/i,
      );
    });

    it('refuses minimal document and reports NaN totals instead of transport tonnage', () => {
      const parsed = handler.parse(createMinimalBADocument());
      expect(parsed.success).toBe(true);

      const unit = parsed.data!.unit;
      expect(Number.isNaN(unit.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(unit.totalWeight)).toBe(true);
      expect(Number.isNaN(unit.remainingTonnage)).toBe(true);
      expect(unit.isValid).toBe(false);
      expect(() => handler.calculateWeight(unit)).toThrow(
        /Construction weight unavailable:/,
      );
    });

    it('refuses non-native document with unresolved equipment mount with narrow token error', () => {
      const doc = createMockBlkDocument({
        type: 'IS Level 2',
        weightClass: 1,
        trooperCount: 4,
        armor: [6],
        equipmentByLocation: {
          Squad: ['UnresolvedBAMount:Body'],
        },
        rawTags: {},
      });

      const parsed = handler.parse(doc);
      expect(parsed.success).toBe(true);

      const unit = parsed.data!.unit;
      expect(Number.isNaN(unit.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(unit.totalWeight)).toBe(true);
      expect(Number.isNaN(unit.remainingTonnage)).toBe(true);
      expect(unit.isValid).toBe(false);
      expect(() => handler.calculateWeight(unit)).toThrow(
        /Construction weight unavailable:.*UnresolvedBAMount/,
      );
    });

    it('refuses non-native documents with invalid armor array, invalid trooperCount, or invalid weightClass', () => {
      const badArmor = handler.parse(
        createMockBlkDocument({ armor: [10, 10, 10, 10], rawTags: {} }),
      );
      expect(badArmor.success).toBe(true);
      expect(Number.isNaN(badArmor.data!.unit.totalWeight)).toBe(true);
      expect(Number.isNaN(badArmor.data!.unit.remainingTonnage)).toBe(true);
      expect(() => handler.calculateWeight(badArmor.data!.unit)).toThrow(
        /Construction weight unavailable:.*armor/i,
      );

      const badCount = handler.parse(createUnusualSquadSizeDocument(7));
      expect(badCount.success).toBe(true);
      expect(Number.isNaN(badCount.data!.unit.totalWeight)).toBe(true);
      expect(Number.isNaN(badCount.data!.unit.remainingTonnage)).toBe(true);
      expect(() => handler.calculateWeight(badCount.data!.unit)).toThrow(
        /Construction weight unavailable:.*Trooper Count/i,
      );

      const badClass = handler.parse(
        createMockBlkDocument({ weightClass: 99, rawTags: {} }),
      );
      expect(badClass.success).toBe(true);
      expect(Number.isNaN(badClass.data!.unit.totalWeight)).toBe(true);
      expect(Number.isNaN(badClass.data!.unit.remainingTonnage)).toBe(true);
      expect(() => handler.calculateWeight(badClass.data!.unit)).toThrow(
        /Construction weight unavailable:.*weightclass/i,
      );
    });
  });

  describe('non-native complete uniform documents preserve exact totals and remainingTonnage', () => {
    it('sets actual squad mass and budget remainingTonnage distinct from transport bay tonnage', () => {
      const mediumParsed = handler.parse(
        createMockBlkDocument({
          tonnage: 4,
          weightClass: 2,
          trooperCount: 4,
          rawTags: {},
        }),
      );
      expect(mediumParsed.success).toBe(true);
      const medium = mediumParsed.data!.unit;
      // 650 kg * 4 = 2.6 t actual; class budget = 4.0 t; transport = 4 t.
      expect(medium.tonnage).toBe(4);
      expect(medium.weightPerTrooper).toBe(650);
      expect(medium.totalWeight).toBe(2.6);
      expect(medium.remainingTonnage).toBe(1.4);
      expect(handler.calculateWeight(medium)).toBe(2.6);
      expect(handler.validate(medium).isValid).toBe(true);

      const palParsed = handler.parse(createPALDocument());
      expect(palParsed.success).toBe(true);
      const pal = palParsed.data!.unit;
      // 280 kg * 4 = 1.12 t actual; PA(L) budget = 1.6 t; transport = 4 t.
      expect(pal.tonnage).toBe(4);
      expect(pal.weightPerTrooper).toBe(280);
      expect(pal.totalWeight).toBe(1.12);
      expect(pal.remainingTonnage).toBe(0.48);
      expect(handler.calculateWeight(pal)).toBe(1.12);
    });

    it('preserves whole-kg remainingTonnage and rejects +1..4 kg overweight on non-native squads', () => {
      // IS Light biped Jump 3 (175 kg) + 6 pts IS Standard armor (300 kg) = 475 kg base.
      // +274 kg squad storage = 749 kg/suit -> 2.996 t actual vs 3.0 t budget -> +0.004 t remaining.
      const under4KgParsed = handler.parse({
        ...createHeterogeneousLightDoc({}),
        equipmentByLocation: {
          Squad: ['Mission Equipment Storage:Body:SIZE:274.0'],
        },
      });
      expect(under4KgParsed.success).toBe(true);
      const under4Kg = under4KgParsed.data!.unit;
      expect(under4Kg.weightPerTrooper).toBe(749);
      expect(under4Kg.totalWeight).toBe(2.996);
      expect(under4Kg.remainingTonnage).toBe(0.004);
      expect(under4Kg.isValid).toBe(true);

      // +275 kg squad storage (750 kg base) + 1 kg on Trooper 1 (751 kg) -> 3.001 t vs 3.0 t budget.
      const over1KgParsed = handler.parse({
        ...createHeterogeneousLightDoc({}),
        equipmentByLocation: {
          Squad: ['Mission Equipment Storage:Body:SIZE:275.0'],
          'Trooper 1': ['Mission Equipment Storage:Body:SIZE:1.0'],
        },
      });
      expect(over1KgParsed.success).toBe(true);
      const over1Kg = over1KgParsed.data!.unit;
      expect(over1Kg.weightPerTrooper).toBe(751);
      expect(over1Kg.totalWeight).toBe(3.001);
      expect(over1Kg.remainingTonnage).toBe(-0.001);
      expect(over1Kg.isValid).toBe(false);
    });
  });

  describe('non-native heterogeneous (unequal) Battle Armor squads', () => {
    it('matches pinned native actual squad mass instead of multiplying maxSuitMassKg * squadSize', () => {
      const nonNativeParsed = handler.parse(createHeterogeneousLightDoc({}));
      const nativeParsed = handler.parse(
        createHeterogeneousLightDoc({ UnitType: 'BattleArmor' }),
      );
      expect(nonNativeParsed.success).toBe(true);
      expect(nativeParsed.success).toBe(true);

      const nonNative = nonNativeParsed.data!.unit;
      const native = nativeParsed.data!.unit;

      expect(nonNative.weightPerTrooper).toBe(675);
      expect(nonNative.tonnage).toBe(4);
      expect(nonNative.totalWeight).toBe(2.1);
      expect(nonNative.remainingTonnage).toBe(0.9);
      expect(handler.calculateWeight(nonNative)).toBe(2.1);
      expect(handler.validate(nonNative).isValid).toBe(true);

      // Exact parity with the native path.
      expect(nonNative.weightPerTrooper).toBe(native.weightPerTrooper);
      expect(nonNative.totalWeight).toBe(native.totalWeight);
      expect(nonNative.remainingTonnage).toBe(native.remainingTonnage);
      expect(handler.calculateWeight(nonNative)).toBe(
        handler.calculateWeight(native),
      );

      // Spoofing totalWeight alone does not corrupt the proven parsed squad mass.
      expect(handler.calculateWeight({ ...nonNative, totalWeight: 0 })).toBe(
        2.1,
      );
    });

    it('preserves heterogeneous squad mass even when sourceTechnology wraps the non-native unit', () => {
      const mixedHetero = createHeterogeneousLightDoc({});
      const parsed = handler.parse({
        ...mixedHetero,
        type: 'Mixed (IS Chassis) Advanced',
      });
      expect(parsed.success).toBe(true);

      const unit = parsed.data!.unit;
      expect(unit.sourceTechnology).toBeDefined();
      expect(unit.totalWeight).toBe(2.1);
      expect(unit.remainingTonnage).toBe(0.9);
      expect(handler.calculateWeight(unit)).toBe(2.1);
    });

    it('refuses non-native docs with unweighed or out-of-range trooper equipment keys', () => {
      const suffixedKey = handler.parse({
        ...createHeterogeneousLightDoc({}),
        equipmentByLocation: {
          Squad: [],
          'Trooper 1 Equipment': ['Mission Equipment Storage:Body:SIZE:200.0'],
        },
      });
      expect(suffixedKey.success).toBe(true);
      expect(Number.isNaN(suffixedKey.data!.unit.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(suffixedKey.data!.unit.totalWeight)).toBe(true);
      expect(Number.isNaN(suffixedKey.data!.unit.remainingTonnage)).toBe(true);
      expect(suffixedKey.data!.unit.isValid).toBe(false);
      expect(() => handler.calculateWeight(suffixedKey.data!.unit)).toThrow(
        /Construction weight unavailable:/,
      );

      const outOfRangeTrooper = handler.parse({
        ...createHeterogeneousLightDoc({}),
        equipmentByLocation: {
          Squad: [],
          'Trooper 5': ['Mission Equipment Storage:Body:SIZE:200.0'],
        },
      });
      expect(outOfRangeTrooper.success).toBe(true);
      expect(Number.isNaN(outOfRangeTrooper.data!.unit.weightPerTrooper)).toBe(
        true,
      );
      expect(Number.isNaN(outOfRangeTrooper.data!.unit.totalWeight)).toBe(true);
      expect(() =>
        handler.calculateWeight(outOfRangeTrooper.data!.unit),
      ).toThrow(/Construction weight unavailable:/);
    });
  });

  describe('mass evidence follows the design through copies and edits', () => {
    it('keeps an unequal headerless squad exact after a deep copy', () => {
      const original = handler.parse(createHeterogeneousLightDoc()).data!.unit;
      const copied = JSON.parse(JSON.stringify(original)) as IBattleArmor;
      expect(copied.equipment).not.toBe(original.equipment);
      expect(handler.calculateWeight({ ...copied, totalWeight: 99 })).toBe(2.1);
    });

    it.each([false, true])(
      'refuses a same-length replacement in a parsed squad (native %s)',
      (native) => {
        const unit = handler.parse(
          createHeterogeneousLightDoc(
            native ? { UnitType: 'BattleArmor' } : {},
          ),
        ).data!.unit;
        const mount = unit.equipment[0];
        expect(mount.equipmentId).toContain('SIZE:200');
        Object.assign(mount, { equipmentId: 'UnresolvedReplacement:Body' });
        expect(handler.validate(unit).errors).toContainEqual(
          expect.stringMatching(
            /Construction weight unavailable:.*per-trooper/i,
          ),
        );
        expect(() => handler.calculateWeight(unit)).toThrow(
          /Construction weight unavailable:.*per-trooper/i,
        );
      },
    );

    it('does not certify the previous mass after a structural change', () => {
      const original = handler.parse(
        createMockBlkDocument({ weightClass: 2, trooperCount: 4, rawTags: {} }),
      ).data!.unit;
      const changed = {
        ...original,
        armorPerTrooper: original.armorPerTrooper - 1,
      };
      expect(() => handler.calculateWeight(changed)).toThrow(
        /Construction weight unavailable:.*suit components/i,
      );
      expect(handler.validate(changed).errors).toContainEqual(
        expect.stringMatching(
          /Construction weight unavailable:.*suit components/i,
        ),
      );
    });

    it('preserves the reason for an incomplete headerless source after copying its mounts', () => {
      const doc = createHeterogeneousLightDoc();
      const broken = handler.parse({
        ...doc,
        equipmentByLocation: { Squad: ['UnresolvedReplacement:Body'] },
      }).data!.unit;
      const edited = {
        ...broken,
        equipment: broken.equipment.map((m) => ({ ...m })),
        weightPerTrooper: 600,
      };
      expect(() => handler.calculateWeight(edited)).toThrow(
        /Construction weight unavailable:.*UnresolvedReplacement/,
      );
    });

    it('does not validate a fractional or non-finite squad in the construction owner', () => {
      const unit = handler.parse(createHeterogeneousLightDoc()).data!.unit;
      for (const n of [1.5, 4.5, Number.NaN]) {
        expect(validateSquadSize(n, unit.techBase).isValid).toBe(false);
      }
    });
  });

  describe('guarded fallback on edited and manually constructed units', () => {
    function parseUniformNonNative(): IBattleArmor {
      const parsed = handler.parse(
        createMockBlkDocument({
          tonnage: 4,
          weightClass: 2,
          trooperCount: 4,
          rawTags: {},
        }),
      );
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
      return parsed.data.unit;
    }

    it('computes clean rounded uniform squad mass when edited uniform inputs are valid', () => {
      const unit = parseUniformNonNative();
      expect(handler.calculateWeight({ ...unit, weightPerTrooper: 700 })).toBe(
        2.8,
      );
      // 0.7 * 3 in IEEE-754 is 2.0999999999999996; nearest-kg rounding yields exact 2.1.
      expect(
        handler.calculateWeight({
          ...unit,
          weightPerTrooper: 700,
          squadSize: 3,
        }),
      ).toBe(2.1);
      expect(handler.calculateWeight({ ...unit, squadSize: 5 })).toBe(3.25);
    });

    it.each([
      Number.NaN,
      0,
      -0,
      -1,
      -500,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      undefined as unknown as number,
    ])(
      'rejects invalid weightPerTrooper (%s) on fallback calculateWeight',
      (badWeight) => {
        const unit = parseUniformNonNative();
        expect(() =>
          handler.calculateWeight({ ...unit, weightPerTrooper: badWeight }),
        ).toThrow(/Construction weight unavailable:.*trooper mass/i);
      },
    );

    it('rejects overflow weightPerTrooper on fallback calculateWeight', () => {
      const unit = parseUniformNonNative();
      expect(() =>
        handler.calculateWeight({
          ...unit,
          weightPerTrooper: Number.MAX_VALUE,
        }),
      ).toThrow(
        /Construction weight unavailable:.*derived Battle Armor squad mass/i,
      );
    });

    it.each([
      0,
      -1,
      -4,
      7,
      10,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      undefined as unknown as number,
    ])(
      'rejects invalid squadSize (%s) in both calculateWeight and validate',
      (badSquadSize) => {
        const unit = parseUniformNonNative();
        expect(() =>
          handler.calculateWeight({ ...unit, squadSize: badSquadSize }),
        ).toThrow(/Construction weight unavailable:.*squad size/i);

        const validation = handler.validate({
          ...unit,
          squadSize: badSquadSize,
        });
        expect(validation.isValid).toBe(false);
        expect(validation.errors).toContain(
          'Battle Armor squad size must be between 1 and 6',
        );
      },
    );

    it('refuses to assume uniform mass when unequal/per-trooper mounts lack proven breakdown', () => {
      const hetero = handler.parse(createHeterogeneousLightDoc({})).data!.unit;

      // Editing weightPerTrooper or squadSize invalidates the parsed breakdown.
      expect(() =>
        handler.calculateWeight({ ...hetero, weightPerTrooper: 700 }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);
      expect(() =>
        handler.calculateWeight({ ...hetero, squadSize: 5 }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);

      // Manually constructed / edited unit carrying a Trooper N mount with no source doc.
      const uniform = parseUniformNonNative();
      const trooperMount: IBattleArmorMountedEquipment = {
        id: 'mount-trooper-1',
        equipmentId: 'Mission Equipment Storage:Body:SIZE:200.0',
        unitLocation: 'Trooper 1',
        name: 'Mission Equipment Storage:Body:SIZE:200.0',
        location: BattleArmorLocation.BODY,
        isAPMount: false,
        isTurretMounted: false,
        isModular: false,
      };
      expect(() =>
        handler.calculateWeight({
          ...uniform,
          equipment: [...uniform.equipment, trooperMount],
        }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);
    });
  });

  describe('native and edited native unit paths', () => {
    function parseAchileus(mutate?: (blk: string) => string): IBattleArmor {
      const raw = getPinnedPersonnelBlk('Achileus BA (Sqd 4) [David]');
      const text = mutate ? mutate(raw) : raw;
      const parsed = handler.parse(parseNativeBlk(text));
      if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
      return parsed.data.unit;
    }

    it('preserves unedited native uniform, heterogeneous, and totalWeight-spoofed paths', () => {
      const achileus = parseAchileus();
      expect(achileus.tonnage).toBe(4);
      expect(achileus.weightPerTrooper).toBe(640);
      expect(achileus.totalWeight).toBe(2.56);
      expect(achileus.remainingTonnage).toBe(0.44);
      expect(handler.calculateWeight(achileus)).toBe(2.56);
      expect(handler.calculateWeight({ ...achileus, totalWeight: 0 })).toBe(
        2.56,
      );

      const overloaded = parseAchileus((blk) =>
        blk.replace(
          '<Trooper 1 Equipment>',
          '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:200.0',
        ),
      );
      expect(overloaded.weightPerTrooper).toBe(840);
      expect(overloaded.totalWeight).toBe(2.76);
      expect(overloaded.remainingTonnage).toBe(0.24);
      expect(handler.calculateWeight(overloaded)).toBe(2.76);
      expect(overloaded.isValid).toBe(false);
    });

    it('reflects edits to weightPerTrooper and squadSize on uniform native units and fails closed on invalid edits', () => {
      const achileus = parseAchileus();

      expect(
        handler.calculateWeight({ ...achileus, weightPerTrooper: 700 }),
      ).toBe(2.8);
      expect(handler.calculateWeight({ ...achileus, squadSize: 5 })).toBe(3.2);

      expect(() =>
        handler.calculateWeight({ ...achileus, weightPerTrooper: Number.NaN }),
      ).toThrow(/Construction weight unavailable:/);
      expect(() =>
        handler.calculateWeight({ ...achileus, weightPerTrooper: -50 }),
      ).toThrow(/Construction weight unavailable:/);
      expect(() =>
        handler.calculateWeight({ ...achileus, weightPerTrooper: 0 }),
      ).toThrow(/Construction weight unavailable:/);
      expect(() =>
        handler.calculateWeight({ ...achileus, squadSize: 0 }),
      ).toThrow(/Construction weight unavailable:/);
      expect(() =>
        handler.calculateWeight({ ...achileus, squadSize: 7 }),
      ).toThrow(/Construction weight unavailable:/);
      expect(() =>
        handler.calculateWeight({ ...achileus, squadSize: 1.5 }),
      ).toThrow(/Construction weight unavailable:/);
    });

    it('refuses edited heterogeneous native units and newly added per-trooper mounts', () => {
      const overloaded = parseAchileus((blk) =>
        blk.replace(
          '<Trooper 1 Equipment>',
          '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:200.0',
        ),
      );
      expect(() =>
        handler.calculateWeight({ ...overloaded, weightPerTrooper: 700 }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);
      expect(() =>
        handler.calculateWeight({ ...overloaded, squadSize: 5 }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);

      const achileus = parseAchileus();
      expect(() =>
        handler.calculateWeight({
          ...achileus,
          equipment: [
            ...achileus.equipment,
            {
              id: 'added-t1',
              equipmentId: 'Mission Equipment Storage:Body:SIZE:100.0',
              unitLocation: 'Trooper 1',
              name: 'Mission Equipment Storage:Body:SIZE:100.0',
              location: BattleArmorLocation.BODY,
              isAPMount: false,
              isTurretMounted: false,
              isModular: false,
            },
          ],
        }),
      ).toThrow(/Construction weight unavailable:.*per-trooper/i);
    });

    it('never hides a genuinely unavailable native BLK when scalar weightPerTrooper is overwritten', () => {
      const broken = parseAchileus((blk) =>
        blk.replace(
          '</Squad Equipment>',
          'NonexistentSuperWeapon:Body\n</Squad Equipment>',
        ),
      );
      expect(Number.isNaN(broken.weightPerTrooper)).toBe(true);
      expect(Number.isNaN(broken.totalWeight)).toBe(true);
      expect(() => handler.calculateWeight(broken)).toThrow(
        /Construction weight unavailable:.*NonexistentSuperWeapon/,
      );
      expect(() =>
        handler.calculateWeight({ ...broken, weightPerTrooper: 600 }),
      ).toThrow(/Construction weight unavailable:.*NonexistentSuperWeapon/);
    });
  });

  describe('shared WeightClass mapping via getBattleArmorUnitWeightClass', () => {
    it.each([
      [
        'PA(L)',
        WeightClass.ULTRALIGHT,
        BattleArmorWeightClass.PA_L,
        createPALDocument,
      ],
      [
        'Light',
        WeightClass.LIGHT,
        BattleArmorWeightClass.LIGHT,
        createLightBADocument,
      ],
      [
        'Medium',
        WeightClass.MEDIUM,
        BattleArmorWeightClass.MEDIUM,
        createMediumBADocument,
      ],
      [
        'Heavy',
        WeightClass.HEAVY,
        BattleArmorWeightClass.HEAVY,
        createHeavyBADocument,
      ],
      [
        'Assault',
        WeightClass.ASSAULT,
        BattleArmorWeightClass.ASSAULT,
        createAssaultBADocument,
      ],
    ] as const)(
      'maps %s Battle Armor to shared WeightClass (%s)',
      (_label, expectedUnitClass, expectedBaClass, makeDoc) => {
        const parsed = handler.parse(makeDoc());
        expect(parsed.success).toBe(true);
        expect(parsed.data!.unit.baWeightClass).toBe(expectedBaClass);
        expect(parsed.data!.unit.weightClass).toBe(expectedUnitClass);
      },
    );

    it('maps pinned native BLKs to shared WeightClass rather than constant Light', () => {
      const waterElemental = handler.parse(
        parseNativeBlk(
          getPinnedPersonnelBlk('Water Elemental Mining Suit (Sqd4)'),
        ),
      );
      expect(waterElemental.success).toBe(true);
      expect(waterElemental.data!.unit.baWeightClass).toBe(
        BattleArmorWeightClass.MEDIUM,
      );
      expect(waterElemental.data!.unit.weightClass).toBe(WeightClass.MEDIUM);
    });
  });
});
