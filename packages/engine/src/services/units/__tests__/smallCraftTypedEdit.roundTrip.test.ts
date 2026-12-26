/**
 * Phase 2 typed Small Craft (`ISmallCraft`) paid armor mass (`armorTonnage` /
 * `<armorWeight>`) parse, validate, edit, export, and cold round-trip tests.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKSmallCraftFile.java:200-204`: restores explicit `<armorWeight>` on load,
 *   else sets `a.setArmorTonnage(a.getArmorWeight())`
 * - `BLKFile.java:1371-1373`: writes `<armorWeight>` ONLY when
 *   `(t instanceof Jumpship || t instanceof SmallCraft) && t.getArmorWeight() != t.getLabArmorTonnage()`
 * - `BLKFile.java:1950-1958`: `armor_tech_level` / `armor_tech` resolution
 * - `SmallCraft.java:783-796`: installed `getArmorWeight()` (primitive 0.66
 *   reversal, `4 * SI` bonus points, `NEXT_HALF_TON` rounding)
 * - `Entity.java:17131-17137`: `setArmorTonnage` / `getLabArmorTonnage`
 * - `BuildingBlock.java:342-372,496-500`: scalar double `<armorWeight>` lines
 */

import type { ISmallCraft } from '@/types/unit/AerospaceInterfaces';

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SmallCraftUnitHandler } from '@/services/units/handlers/SmallCraftUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { projectAerospaceBlkDefinition } from '@/services/units/importBLKDefinition.aerospace';
import { BlkProjectionError } from '@/services/units/importBLKDefinition.helpers';
import { PINNED_BLKS } from '@/services/units/unitLoaderService/__tests__/aerospaceNumericRoundTrip.fixtures';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { computeAerospaceConstructionMass } from '@/utils/construction/aerospace/sourceMass';

import legalityFixtures from '../handlers/__tests__/fixtures/source-load-legality.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const parser = new BlkParserService();
const handler = new SmallCraftUnitHandler();
const blkExporter = getBlkExportService();

const RAW_DRAGONSTAR = PINNED_BLKS.dragonstar3060.content;
const RAW_INTREPID = PINNED_BLKS.intrepid2331.content;
const RAW_BUS = legalityFixtures.nativeValidity.rows.find((row) =>
  row.path.endsWith('/Bus S-7AC.blk'),
)!.content;

function appendArmorWeightTag(blk: string, value: string): string {
  return `${blk.trimEnd()}\n\n<armorWeight>\n${value}\n</armorWeight>\n`;
}

function parseBlkOrThrow(blk: string) {
  const parsed = parser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function parseSmallCraftOrThrow(blk: string): ISmallCraft {
  const doc = parseBlkOrThrow(blk);
  const result = handler.parse(doc);
  if (!result.success) {
    throw new Error(
      `SmallCraftUnitHandler.parse failed: ${result.error.errors.join('; ')}`,
    );
  }
  return result.data.unit;
}

async function importPortableAerospace(blk: string) {
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${JSON.stringify(imported.error)}`,
    );
  }
  const cloned = JSON.parse(JSON.stringify(imported.data.definition)) as Record<
    string,
    unknown
  >;
  delete cloned.blkSource;
  delete cloned.aerospaceEditor;
  const parsed = UnitContract.parse(cloned);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error('Expected aerospace contract definition');
  }
  return parsed;
}

describe('Small Craft typed ISmallCraft paid armor mass edit round-trip', () => {
  describe('SmallCraftUnitHandler parse & validate for native <armorWeight>', () => {
    it('omits armorTonnage when <armorWeight> is absent and surfaces valid values including explicit zero', () => {
      const stock = parseSmallCraftOrThrow(RAW_DRAGONSTAR);
      expect(Object.hasOwn(stock, 'armorTonnage')).toBe(false);
      expect(stock.armorTonnage).toBeUndefined();

      const divergent = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      expect(divergent.armorTonnage).toBe(18.5);

      const matching = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '16.5'),
      );
      expect(matching.armorTonnage).toBe(16.5);

      for (const rawZero of ['0', '0.0', '-0']) {
        const zeroUnit = parseSmallCraftOrThrow(
          appendArmorWeightTag(RAW_DRAGONSTAR, rawZero),
        );
        expect(Object.hasOwn(zeroUnit, 'armorTonnage')).toBe(true);
        expect(Object.is(zeroUnit.armorTonnage, 0)).toBe(true);
      }
    });

    it('fails closed at SmallCraftUnitHandler.parse on empty, malformed, multi-line, negative, or non-finite <armorWeight>', () => {
      for (const bad of [
        '',
        '   ',
        '-0.5',
        '-3',
        'NaN',
        'Infinity',
        '-Infinity',
        'abc',
        '0x10',
        '18.5\n20',
      ]) {
        const doc = parseBlkOrThrow(appendArmorWeightTag(RAW_DRAGONSTAR, bad));
        const parsed = handler.parse(doc);
        expect(parsed.success).toBe(false);
        if (!parsed.success) {
          expect(parsed.error.errors.join(' ')).toMatch(/armorWeight/i);
        }
      }
    });

    it('validates explicit ISmallCraft.armorTonnage in SmallCraftUnitHandler.validate', () => {
      const stock = parseSmallCraftOrThrow(RAW_DRAGONSTAR);
      expect(handler.validate(stock).isValid).toBe(true);
      expect(handler.validate({ ...stock, armorTonnage: 0 }).isValid).toBe(
        true,
      );
      expect(handler.validate({ ...stock, armorTonnage: 18.5 }).isValid).toBe(
        true,
      );

      for (const invalid of [
        -0.5,
        -1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        '18.5' as unknown as number,
      ]) {
        const result = handler.validate({ ...stock, armorTonnage: invalid });
        expect(result.isValid).toBe(false);
        expect(result.errors.join(' ')).toMatch(/armorWeight/i);
      }
    });
  });

  describe('explicit ISmallCraft paid mass edits (including 0) and cold round-trips', () => {
    it('exports and cold round-trips explicit armorTonnage edits (including 0 and -0) on stock ISmallCraft', async () => {
      const stock = parseSmallCraftOrThrow(RAW_DRAGONSTAR);

      // Edit stock ISmallCraft to divergent 18.5t (installed is 16.5t)
      const raised: ISmallCraft = { ...stock, armorTonnage: 18.5 };
      const firstExport = blkExporter.export(raised);
      expect(firstExport.success).toBe(true);
      expect(firstExport.content).toContain(
        '<armorWeight>\n18.5\n</armorWeight>',
      );

      // Re-parse into ISmallCraft and re-export (cold round-trip idempotence)
      const reparsed = parseSmallCraftOrThrow(firstExport.content!);
      expect(reparsed.armorTonnage).toBe(18.5);
      const secondExport = blkExporter.export(reparsed);
      expect(secondExport.success).toBe(true);
      expect(secondExport.content).toBe(firstExport.content);

      // Portable import agrees with source mass/armor
      const portable = await importPortableAerospace(firstExport.content!);
      expect(portable.armor?.paidTonnage).toBe(18.5);
      expect(mapAerospaceDefinitionToState(portable).armorTonnage).toBe(18.5);

      // Edit stock ISmallCraft to explicit 0 and -0 (installed is 16.5t)
      for (const zero of [0, -0]) {
        const zeroEdited: ISmallCraft = { ...stock, armorTonnage: zero };
        const zeroExport = exportAerospaceUnit(zeroEdited);
        expect(zeroExport.success).toBe(true);
        expect(zeroExport.content).toContain(
          '<armorWeight>\n0\n</armorWeight>',
        );

        const reparsedZero = parseSmallCraftOrThrow(zeroExport.content!);
        expect(Object.is(reparsedZero.armorTonnage, 0)).toBe(true);
        const zeroSourceArmor = resolveAerospaceSourceArmor(
          parseBlkOrThrow(zeroExport.content!),
        );
        expect(zeroSourceArmor.supported).toBe(true);
        if (zeroSourceArmor.supported) {
          expect(zeroSourceArmor.weight).toBe(0);
          expect(zeroSourceArmor.allocatedWeight).toBe(16.5);
        }
      }

      // Matching edit (16.5t or ULP noise) omits <armorWeight>
      for (const matching of [16.5, 16.5 + 1e-15]) {
        const matchedExport = exportAerospaceUnit({
          ...stock,
          armorTonnage: matching,
        });
        expect(matchedExport.success).toBe(true);
        expect(matchedExport.content).not.toContain('<armorWeight>');
      }
    });

    it('honors a new explicit armorTonnage (including 0) alongside armor/SI/armorType edits', () => {
      const divergent = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );

      // Edit arc armor (288 -> 282 pts -> 16.5t installed) AND supply new paid 20t
      const editedHigher: ISmallCraft = {
        ...divergent,
        armorByArc: { ...divergent.armorByArc, nose: 70 },
        armorTonnage: 20,
      };
      const higherExport = blkExporter.export(editedHigher);
      expect(higherExport.success).toBe(true);
      expect(higherExport.content).toContain(
        '<armorWeight>\n20\n</armorWeight>',
      );
      expect(parseSmallCraftOrThrow(higherExport.content!).armorTonnage).toBe(
        20,
      );

      // Edit arc armor AND supply new explicit zero budget (0t vs 16.5t installed)
      const editedZero: ISmallCraft = {
        ...divergent,
        armorByArc: { ...divergent.armorByArc, nose: 70 },
        armorTonnage: 0,
      };
      const zeroExport = blkExporter.export(editedZero);
      expect(zeroExport.success).toBe(true);
      expect(zeroExport.content).toContain('<armorWeight>\n0\n</armorWeight>');
      expect(
        Object.is(parseSmallCraftOrThrow(zeroExport.content!).armorTonnage, 0),
      ).toBe(true);

      // Edit SI (6 -> 8, installed drops from 16.5t -> 16.0t) AND set armorTonnage: 16 -> matches -> omit
      const siMatched: ISmallCraft = {
        ...divergent,
        structuralIntegrity: 8,
        armorTonnage: 16,
      };
      const siMatchedExport = blkExporter.export(siMatched);
      expect(siMatchedExport.success).toBe(true);
      expect(siMatchedExport.content).not.toContain('<armorWeight>');

      // Edit armorType to IS Ferro-Aluminum (19 -> 17.92 pts/t, 264/17.92 = 14.73 -> 15.0t installed)
      // Supply matching 15t -> omit; supply divergent 17t -> emit
      const faMatched: ISmallCraft = {
        ...divergent,
        armorType: 19,
        armorTonnage: 15,
      };
      expect(blkExporter.export(faMatched).content).not.toContain(
        '<armorWeight>',
      );
      const faDivergent: ISmallCraft = {
        ...divergent,
        armorType: 19,
        armorTonnage: 17,
      };
      expect(blkExporter.export(faDivergent).content).toContain(
        '<armorWeight>\n17\n</armorWeight>',
      );
    });

    it('round-trips cross-tech Bus S-7AC (Clan hull + IS armor_tech_level 1) idempotently across 2 passes', () => {
      const bus = parseSmallCraftOrThrow(RAW_BUS);
      const editedBus: ISmallCraft = { ...bus, armorTonnage: 12.5 };

      const firstExport = blkExporter.export(editedBus);
      expect(firstExport.success).toBe(true);
      expect(firstExport.content).toContain('<armor_tech>\n1\n</armor_tech>');
      expect(firstExport.content).toContain(
        '<armorWeight>\n12.5\n</armorWeight>',
      );

      // Second pass cold parse & export must preserve IS armor_tech 1 AND <armorWeight> 12.5
      const secondUnit = parseSmallCraftOrThrow(firstExport.content!);
      expect(secondUnit.armorTonnage).toBe(12.5);
      const secondExport = blkExporter.export(secondUnit);
      expect(secondExport.success).toBe(true);
      expect(secondExport.content).toBe(firstExport.content);

      const sourceMass = computeAerospaceConstructionMass(
        parseBlkOrThrow(secondExport.content!),
      );
      expect(sourceMass?.available).toBe(true);
      if (sourceMass?.available) {
        expect(sourceMass.terms.getWeightArmor).toBe(12.5);
      }

      // Changing Bus S-7AC armorType to Ferro-Aluminum (19) resets armor_tech to Clan (24 pts/t -> 7.5t installed)
      const busClanFaMatched: ISmallCraft = {
        ...bus,
        armorType: 19,
        armorTonnage: 7.5,
      };
      const faExport = blkExporter.export(busClanFaMatched);
      expect(faExport.success).toBe(true);
      expect(faExport.content).toContain('<armor_tech>\n2\n</armor_tech>');
      expect(faExport.content).not.toContain('<armorWeight>');
    });

    it('supports detached / manually constructed ISmallCraft without nativeAerospaceConstruction', () => {
      const stock = parseSmallCraftOrThrow(RAW_INTREPID);
      const detachedBase: ISmallCraft = {
        ...stock,
        nativeAerospaceConstruction: undefined,
      };

      // Without armorTonnage -> omits <armorWeight>
      const noPaid = blkExporter.export(detachedBase);
      expect(noPaid.success).toBe(true);
      expect(noPaid.content).not.toContain('<armorWeight>');

      // Primitive Intrepid installed is 20.0t; explicit 20.5t emits and round-trips
      const detachedRedundant: ISmallCraft = {
        ...detachedBase,
        armorTonnage: 20.5,
      };
      const redundantExport = blkExporter.export(detachedRedundant);
      expect(redundantExport.success).toBe(true);
      expect(redundantExport.content).toContain(
        '<armorWeight>\n20.5\n</armorWeight>',
      );
      expect(
        parseSmallCraftOrThrow(redundantExport.content!).armorTonnage,
      ).toBe(20.5);

      // Detached with explicit 0 -> emits <armorWeight>\n0\n</armorWeight>
      const detachedZero: ISmallCraft = { ...detachedBase, armorTonnage: 0 };
      const zeroExport = blkExporter.export(detachedZero);
      expect(zeroExport.success).toBe(true);
      expect(zeroExport.content).toContain('<armorWeight>\n0\n</armorWeight>');

      // Detached with matching 20.0t -> omits <armorWeight>
      const detachedMatching: ISmallCraft = {
        ...detachedBase,
        armorTonnage: 20,
      };
      expect(blkExporter.export(detachedMatching).content).not.toContain(
        '<armorWeight>',
      );

      // Detached after editing BOTH armorByArc AND keeping armorTonnage: 18.5 -> unambiguous live edit
      const divergent = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const detachedEdited: ISmallCraft = {
        ...divergent,
        nativeAerospaceConstruction: undefined,
        armorByArc: { ...divergent.armorByArc, nose: 70 },
      };
      const detachedEditedExport = blkExporter.export(detachedEdited);
      expect(detachedEditedExport.success).toBe(true);
      expect(detachedEditedExport.content).toContain(
        '<armorWeight>\n18.5\n</armorWeight>',
      );
    });
  });

  describe('stale imported mass drop guard & no stale fallback resurrection', () => {
    it('drops stale unedited imported armorTonnage (including imported 0) after armor-affecting edits without a new budget', () => {
      const divergent = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const importedZero = parseSmallCraftOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '0'),
      );

      const armorAffectingEdits: readonly ISmallCraft[] = [
        { ...divergent, armorByArc: { ...divergent.armorByArc, nose: 70 } },
        { ...divergent, structuralIntegrity: 8 },
        { ...divergent, armorType: 19 },
        { ...divergent, motionType: AerospaceMotionType.AERODYNE },
        { ...divergent, tonnage: 160 },
        { ...divergent, techBase: TechBase.CLAN, sourceTechnology: undefined },
        {
          ...importedZero,
          armorByArc: { ...importedZero.armorByArc, nose: 70 },
        },
      ];

      for (const edited of armorAffectingEdits) {
        const exported = blkExporter.export(edited);
        expect(exported.success).toBe(true);
        expect(exported.content).not.toContain('<armorWeight>');
      }
    });

    it('never resurrects stale nativeDoc <armorWeight> when armorTonnage is explicitly cleared to undefined', () => {
      const divergentDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const divergent = handler.parse(divergentDoc).data!.unit;
      expect(divergent.armorTonnage).toBe(18.5);

      const cleared: ISmallCraft = { ...divergent, armorTonnage: undefined };

      // Export must NOT resurrect 18.5 from nativeAerospaceConstruction
      const exported = blkExporter.export(cleared);
      expect(exported.success).toBe(true);
      expect(exported.content).not.toContain('<armorWeight>');

      // Portable projection must NOT resurrect 18.5 from document.rawTags
      const projected = projectAerospaceBlkDefinition(divergentDoc, cleared);
      const armor = projected.armor as Record<string, unknown>;
      expect(Object.hasOwn(armor, 'paidTonnage')).toBe(false);
    });

    it('preserves legacy nativeDoc <armorWeight> when an unedited ISmallCraft lacks an own armorTonnage property and fails closed if malformed', () => {
      const divergentDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const legacyUnit = {
        ...handler.parse(divergentDoc).data!.unit,
      } as Record<string, unknown>;
      delete legacyUnit.armorTonnage;

      const exported = blkExporter.export(legacyUnit as unknown as ISmallCraft);
      expect(exported.success).toBe(true);
      expect(exported.content).toContain('<armorWeight>\n18.5\n</armorWeight>');

      // Attached malformed nativeDoc without own armorTonnage -> fails closed on export
      const stock = parseSmallCraftOrThrow(RAW_DRAGONSTAR);
      const badDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '-3'),
      );
      const badExport = blkExporter.export({
        ...stock,
        nativeAerospaceConstruction: badDoc,
      });
      expect(badExport.success).toBe(false);
      expect(badExport.errors.join(' ')).toMatch(/armorWeight/i);
    });
  });

  describe('fail-closed validation on export and portable projection', () => {
    it('fails closed on invalid ISmallCraft.armorTonnage during BLK export and projectAerospaceBlkDefinition', () => {
      const stockDoc = parseBlkOrThrow(RAW_DRAGONSTAR);
      const stock = handler.parse(stockDoc).data!.unit;

      for (const invalid of [
        -0.5,
        -1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        '18.5' as unknown as number,
      ]) {
        const badUnit: ISmallCraft = { ...stock, armorTonnage: invalid };
        const exported = exportAerospaceUnit(badUnit);
        expect(exported.success).toBe(false);
        expect(exported.errors.join(' ')).toMatch(/armorWeight/i);

        expect(() => projectAerospaceBlkDefinition(stockDoc, badUnit)).toThrow(
          BlkProjectionError,
        );
      }
    });

    it('projects live edited ISmallCraft.armorTonnage (including 0) and drops stale mass after armor edits in projectAerospaceBlkDefinition', () => {
      const divergentDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const divergent = handler.parse(divergentDoc).data!.unit;

      const liveZero = projectAerospaceBlkDefinition(divergentDoc, {
        ...divergent,
        armorTonnage: 0,
      });
      expect(
        Object.is((liveZero.armor as Record<string, unknown>).paidTonnage, 0),
      ).toBe(true);

      const staleAfterEdit = projectAerospaceBlkDefinition(divergentDoc, {
        ...divergent,
        armorByArc: { ...divergent.armorByArc, nose: 70 },
      });
      expect(
        Object.hasOwn(
          staleAfterEdit.armor as Record<string, unknown>,
          'paidTonnage',
        ),
      ).toBe(false);
    });
  });
});
