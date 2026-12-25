/**
 * Infantry Editor BLK Round-Trip Tests (`BlkExportInfantry`).
 *
 * Proves detached (`librarySource: undefined`) and edited (`isModified: true`)
 * `InfantryState` BLK export preserves all represented typed facts through
 * single-owner `resolveEffectiveInfantryFacts`, while preserving native
 * `IInfantry` and fresh-draft guards and failing closed on invalid drafts.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:784-785,852-856,981-1041,1167-1247`
 * - `BLKInfantryFile.java:78-111,181-260,264-339,357-388`
 * - `ConvInfantry.java:102-125,1238-1328,1980-2105,2200-2209,2886-2893`
 * - `ProstheticEnhancementType.java:44-63,211-237`
 */

import {
  blkExporter,
  loadCatalogDoc,
  openFromContract,
  detach,
  exportBlkOrThrow,
  parseBlkOrThrow,
  fieldGunLines,
  trooperLines,
  importBlkOrThrow,
} from '@/services/units/__tests__/infantryBlkRoundTrip.test-helpers';
import { UnitContract } from '@/types/contracts';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { computeInfantryCarryingWeightFromContract } from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';

describe('BlkExportInfantry — detached & edited editor round-trips', () => {
  describe('mounted installations: retain, reassign, remove, duplicates, and ammo pruning', () => {
    it('retains non-catalog Clan LBX-10 field guns & ammo when detached and modified', async () => {
      const doc = loadCatalogDoc(
        'clan-field-gun-point-tracked-clbx10-advanced.json',
      );
      const stockWeight = computeInfantryCarryingWeightFromContract(doc);
      const stockBV = calculateUnitBV(doc);

      const blk = exportBlkOrThrow(detach(openFromContract(doc), true));
      const parsed = parseBlkOrThrow(blk);
      expect(computeInfantrySourceConstruction(parsed)).toEqual(stockWeight);
      const reimported = await importBlkOrThrow(blk);
      expect(calculateUnitBV(reimported)).toBe(stockBV);
    });
  });

  describe('armor kits, custom divisor/name, armor flags, specializations, AntiMekGear, augmentations, prosthetics, and extras', () => {
    it('emits disposableWeapon and srmMunition when present on detached/edited infantry', () => {
      const baseFoot = loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json');
      const withExtras = UnitContract.parse({
        ...baseFoot,
        rulesLevel: 'ADVANCED',
        disposableWeapon: 'InfantryDisposableSRM',
        srmMunition: 'Inferno',
      });
      const blk = exportBlkOrThrow(detach(openFromContract(withExtras), true));
      const parsed = parseBlkOrThrow(blk);
      expect(parsed.rawTags['disposableWeapon']).toBe('InfantryDisposableSRM');
      expect(parsed.rawTags['srmMunition']).toBe('Inferno');
    });
  });

  describe('fresh-draft guards and fail-closed negative controls', () => {
    it('does not silently invent source tags on a fresh default draft, and writes canonical kit name when fresh draft selects an armor kit', () => {
      const fresh = createDefaultInfantryState();
      const freshBlk = exportBlkOrThrow(fresh);
      const freshParsed = parseBlkOrThrow(freshBlk);
      expect(freshParsed.motionType).toBe('Leg');
      expect(freshParsed.armorKit).toBeUndefined();
      expect(freshParsed.rawTags['armordivisor']).toBeUndefined();
      expect(freshParsed.rawTags['specialization']).toBeUndefined();
      expect(freshParsed.rawTags['antimek']).toBeUndefined();
      expect(freshParsed.rawTags['augmentation']).toBeUndefined();
      expect(freshParsed.rawTags['disposableWeapon']).toBeUndefined();
      expect(freshParsed.rawTags['srmMunition']).toBeUndefined();
      expect(trooperLines(freshParsed)).toEqual([]);
      expect(fieldGunLines(freshParsed)).toEqual([]);

      // Fresh draft with Flak armor kit writes canonical MegaMek kit name once, with the troopers' equipment
      const flakDraft: InfantryState = {
        ...fresh,
        armorKit: InfantryArmorKit.FLAK,
      };
      const flakBlk = exportBlkOrThrow(flakDraft);
      const flakParsed = parseBlkOrThrow(flakBlk);
      expect(flakParsed.armorKit).toBeUndefined();
      expect(trooperLines(flakParsed)).toEqual(['Flak, Standard']);

      // Fresh draft with dermal_armor augmentation at default damageDivisor (1) succeeds without bogus armordivisor
      const dermalDraft: InfantryState = {
        ...fresh,
        isAugmented: true,
        augmentationType: 'dermal_armor',
      };
      const dermalParsed = parseBlkOrThrow(exportBlkOrThrow(dermalDraft));
      expect(dermalParsed.rawTags['augmentation']).toBe('dermal_armor');
      expect(dermalParsed.rawTags['armordivisor']).toBeUndefined();

      // Fresh draft with UMU + umuMP 2 exports Motorized SCUBA + SCUBA specialization bit (4096)
      const scubaDraft: InfantryState = {
        ...fresh,
        motionType: SquadMotionType.UMU,
        umuMP: 2,
      };
      const scubaParsed = parseBlkOrThrow(exportBlkOrThrow(scubaDraft));
      expect(scubaParsed.motionType).toBe('Motorized SCUBA');
      expect(scubaParsed.rawTags['specialization']).toBe('4096');
    });

    it('fails closed on duplicate/missing/mismatched assignment identities, invalid beast mount, ambiguous Mechanized, invalid prosthetics, and tag injection', () => {
      const ac5 = findFieldGunById('ac5')!;
      const baseFoot = detach(
        openFromContract(loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json')),
        true,
      );

      // Duplicate assignmentId claimed twice
      const dupClaim = blkExporter.export({
        ...baseFoot,
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'autocannon-5',
            name: 'Autocannon/5',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
        ],
        fieldGuns: [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 0,
          },
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-0',
            sourceRow: 0,
          },
        ],
      });
      expect(dupClaim.success).toBe(false);

      // Missing assignmentId
      const missingClaim = blkExporter.export({
        ...baseFoot,
        mountedInstallations: [],
        fieldGuns: [
          {
            ...buildFieldGun(ac5, 0),
            assignmentId: 'inf-mount-99',
            sourceRow: 99,
          },
        ],
      });
      expect(missingClaim.success).toBe(false);

      // Invalid beast mount
      const badBeast = blkExporter.export({
        ...baseFoot,
        motionType: SquadMotionType.BEAST,
        beastMount: 'Beast:NotARealBeast',
      });
      expect(badBeast.success).toBe(false);

      // Ambiguous Mechanized
      const ambiguousMech = blkExporter.export({
        ...createDefaultInfantryState(),
        motionType: SquadMotionType.MECHANIZED,
        infantryMotive: InfantryMotive.FOOT,
      });
      expect(ambiguousMech.success).toBe(false);

      // Unknown prosthetic slot
      const badSlot = blkExporter.export({
        ...baseFoot,
        isAugmented: true,
        augmentationType: 'pl_ienhanced',
        prostheticEnhancements: { bogusSlot: 'BALLISTIC' },
      });
      expect(badSlot.success).toBe(false);

      // Unknown prosthetic enhancement value
      const badEnhancement = blkExporter.export({
        ...baseFoot,
        isAugmented: true,
        augmentationType: 'pl_ienhanced',
        prostheticEnhancements: { prostheticEnhancement1: 'PlasmaClaw9000' },
      });
      expect(badEnhancement.success).toBe(false);

      // Unknown armor flag
      const badFlag = blkExporter.export({
        ...baseFoot,
        armorFlags: ['not_a_real_armor_flag'],
      });
      expect(badFlag.success).toBe(false);

      // Tag injection in disposableWeapon
      const badLine = blkExporter.export({
        ...baseFoot,
        disposableWeapon: 'Bad\n<UnitType>Tank</UnitType>',
      });
      expect(badLine.success).toBe(false);
    });
  });
});
