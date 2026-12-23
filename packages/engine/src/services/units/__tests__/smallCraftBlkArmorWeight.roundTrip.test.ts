/**
 * Small Craft native BLK `<armorWeight>` import/export parity and cold
 * round-trip tests at native supported boundaries.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:1371-1373`: writes `<armorWeight>` ONLY when
 *   `(t instanceof Jumpship || t instanceof SmallCraft) && t.getArmorWeight() != t.getLabArmorTonnage()`
 * - `BLKSmallCraftFile.java:200-204`: restores explicit `<armorWeight>` on load,
 *   else sets `a.setArmorTonnage(a.getArmorWeight())`
 * - `SmallCraft.java:783-796`: installed `getArmorWeight()` (primitive 0.66
 *   reversal, `4 * SI` bonus points, `NEXT_HALF_TON` rounding)
 * - `TestSmallCraft.java:844`, `TestEntity.java:584-586,600-616`
 * - `BLKAeroSpaceFighterFile.java:212`, `BLKConvFighterFile.java:174`,
 *   `BLKFixedWingSupportFile.java:168`: fighter/FWS loaders ignore `<armorWeight>`
 */

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { getBlkExportService } from '@/services/conversion/BlkExportService';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SmallCraftUnitHandler } from '@/services/units/handlers/SmallCraftUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { PINNED_BLKS } from '@/services/units/unitLoaderService/__tests__/aerospaceNumericRoundTrip.fixtures';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { computeAerospaceConstructionMass } from '@/utils/construction/aerospace/sourceMass';

import legalityFixtures from '../handlers/__tests__/fixtures/source-load-legality.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const parser = new BlkParserService();
const blkExporter = getBlkExportService();

const RAW_DRAGONSTAR = PINNED_BLKS.dragonstar3060.content;
const RAW_INTREPID = PINNED_BLKS.intrepid2331.content;
const RAW_AHAB = PINNED_BLKS.ahab443.content;
const RAW_KING_KARNOV = PINNED_BLKS.kingKarnovKc6.content;
const RAW_BUS = legalityFixtures.nativeValidity.rows.find((row) =>
  row.path.endsWith('/Bus S-7AC.blk'),
)!.content;

const RAW_CONV_FIGHTER = `<BlockVersion>
1
</BlockVersion>
<Version>
MAM0
</Version>
<UnitType>
ConvFighter
</UnitType>
<Name>
Probe ConvFighter
</Name>
<Model>
CF-1
</Model>
<year>
3050
</year>
<type>
IS Level 2
</type>
<motion_type>
Aerodyne
</motion_type>
<Tonnage>
30
</Tonnage>
<SafeThrust>
5
</SafeThrust>
<engine_type>
1
</engine_type>
<heatsinks>
0
</heatsinks>
<sink_type>
0
</sink_type>
<fuel>
160
</fuel>
<armor_type>
0
</armor_type>
<armor_tech_level>
1
</armor_tech_level>
<armor>
10
6
6
8
</armor>
<Nose Equipment>
ISMachineGun
</Nose Equipment>`;

function appendArmorWeightTag(blk: string, value: string): string {
  return `${blk.trimEnd()}\n\n<armorWeight>\n${value}\n</armorWeight>\n`;
}

function replaceTag(blk: string, tag: string, value: string): string {
  return blk.replace(
    new RegExp(`<${tag}>[\\s\\S]*?<\\/${tag}>`, 'i'),
    `<${tag}>\n${value}\n</${tag}>`,
  );
}

function stripTransientFields(raw: unknown): AerospaceDefinition {
  const cloned = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  delete cloned.blkSource;
  delete cloned.aerospaceEditor;
  const parsed = UnitContract.parse(cloned);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error('Expected aerospace contract definition');
  }
  return parsed;
}

async function importPortableAerospace(
  blk: string,
): Promise<AerospaceDefinition> {
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${JSON.stringify(imported.error)}`,
    );
  }
  return stripTransientFields(imported.data.definition);
}

function parseBlkOrThrow(blk: string) {
  const parsed = parser.parse(blk);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

describe('Small Craft native BLK <armorWeight> import/export and cold round-trips', () => {
  describe('BLK import (importBLKDefinition.aerospace)', () => {
    it('emits strict armor.paidTonnage on divergent Small Craft <armorWeight> across standard, primitive, cross-tech, ferro-aluminum, mixed-tech, and legacy code 0', async () => {
      // Dragonstar: 150t Spheroid IS AEROSPACE (41), SI 6 (24 free), 288 pts -> 16.5t installed
      const dragonstarOver = await importPortableAerospace(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      expect(dragonstarOver.armor?.paidTonnage).toBe(18.5);
      expect(mapAerospaceDefinitionToState(dragonstarOver).armorTonnage).toBe(
        18.5,
      );

      // Dragonstar with cleared 0/0/0/0 arcs (0t installed) and paid 16.5t
      const dragonstarCleared = await importPortableAerospace(
        appendArmorWeightTag(
          replaceTag(RAW_DRAGONSTAR, 'armor', '0\n0\n0\n0'),
          '16.5',
        ),
      );
      expect(dragonstarCleared.armor?.paidTonnage).toBe(16.5);

      // Intrepid (2331): 150t Aerodyne Primitive (40), SI 10 (40 free), 237 pts -> ceil(237/0.66)=360 -> 20.0t installed
      const intrepidRedundantHalfTon = await importPortableAerospace(
        appendArmorWeightTag(RAW_INTREPID, '20.5'),
      );
      expect(intrepidRedundantHalfTon.armor?.paidTonnage).toBe(20.5);
      expect(
        mapAerospaceDefinitionToState(intrepidRedundantHalfTon).armorTonnage,
      ).toBe(20.5);

      // Bus S-7AC: Clan hull with explicit IS armor_tech_level 1 (16 pts/t) -> 11t installed
      const busOver = await importPortableAerospace(
        appendArmorWeightTag(RAW_BUS, '12.5'),
      );
      expect(busOver.armor?.paidTonnage).toBe(12.5);

      // Bus S-7AC without armor_tech_level -> inherits Clan 20 pts/t -> 9t installed
      const busClanInherited = await importPortableAerospace(
        appendArmorWeightTag(
          RAW_BUS.replace(/<armor_tech_level>[^<]+<\/armor_tech_level>/i, ''),
          '10.5',
        ),
      );
      expect(busClanInherited.armor?.paidTonnage).toBe(10.5);

      // Legacy armor_type 0 normalized to AEROSPACE (41)
      const dragonstarLegacyZeroCode = await importPortableAerospace(
        appendArmorWeightTag(
          replaceTag(RAW_DRAGONSTAR, 'armor_type', '0'),
          '19',
        ),
      );
      expect(dragonstarLegacyZeroCode.armor?.type).toBe('AEROSPACE');
      expect(dragonstarLegacyZeroCode.armor?.paidTonnage).toBe(19);

      // Small Craft Clan Ferro-Aluminum (code 19, armor_tech_level 2 -> 24 pts/t):
      // Dragonstar 288 pts, SI 6 (24 free) -> (288-24)/24 = 11.0t installed
      const dragonstarClanFaMatching = await importPortableAerospace(
        appendArmorWeightTag(
          replaceTag(
            replaceTag(RAW_DRAGONSTAR, 'armor_type', '19'),
            'armor_tech_level',
            '2',
          ),
          '11',
        ),
      );
      expect(
        Object.hasOwn(dragonstarClanFaMatching.armor ?? {}, 'paidTonnage'),
      ).toBe(false);

      const dragonstarClanFaDivergent = await importPortableAerospace(
        appendArmorWeightTag(
          replaceTag(
            replaceTag(RAW_DRAGONSTAR, 'armor_type', '19'),
            'armor_tech_level',
            '2',
          ),
          '13.5',
        ),
      );
      expect(dragonstarClanFaDivergent.armor?.paidTonnage).toBe(13.5);

      // Mixed (Clan Chassis) Small Craft inheriting Clan 20 pts/t (installed = (288-24)/20 = 13.5t)
      const mixedClanBlk = replaceTag(
        RAW_DRAGONSTAR.replace(
          /<armor_tech_level>[^<]+<\/armor_tech_level>/i,
          '',
        ),
        'type',
        'Mixed (Clan Chassis)',
      );
      const mixedMatching = await importPortableAerospace(
        appendArmorWeightTag(mixedClanBlk, '13.5'),
      );
      expect(Object.hasOwn(mixedMatching.armor ?? {}, 'paidTonnage')).toBe(
        false,
      );
      const mixedDivergent = await importPortableAerospace(
        appendArmorWeightTag(mixedClanBlk, '15'),
      );
      expect(mixedDivergent.armor?.paidTonnage).toBe(15);
    });

    it('preserves explicit zero <armorWeight> (0, 0.0, -0) when Small Craft installed armor > 0', async () => {
      for (const rawZero of ['0', '0.0', '-0']) {
        const imported = await importPortableAerospace(
          appendArmorWeightTag(RAW_DRAGONSTAR, rawZero),
        );
        expect(Object.hasOwn(imported.armor ?? {}, 'paidTonnage')).toBe(true);
        expect(Object.is(imported.armor?.paidTonnage, 0)).toBe(true);

        const state = mapAerospaceDefinitionToState(imported);
        expect(state.armorTonnage).toBe(0);
        const mass = computeAerospaceEditorMass(state);
        expect(mass.available).toBe(true);
        if (mass.available) {
          expect(mass.terms.getWeightArmor).toBe(0);
          const armor = resolveAerospaceSourceArmor(mass.document);
          expect(armor.supported).toBe(true);
          if (armor.supported) {
            expect(armor.weight).toBe(0);
            expect(armor.allocatedWeight).toBe(16.5);
          }
        }
      }
    });

    it('omits armor.paidTonnage when Small Craft <armorWeight> is absent, matches installed weight, has ULP noise, or matches SI-bonus-only 0t', async () => {
      const stock = await importPortableAerospace(RAW_DRAGONSTAR);
      expect(Object.hasOwn(stock.armor ?? {}, 'paidTonnage')).toBe(false);

      const matchingDragonstar = await importPortableAerospace(
        appendArmorWeightTag(RAW_DRAGONSTAR, '16.5'),
      );
      expect(Object.hasOwn(matchingDragonstar.armor ?? {}, 'paidTonnage')).toBe(
        false,
      );

      const ulpNoise = await importPortableAerospace(
        appendArmorWeightTag(RAW_DRAGONSTAR, String(16.5 + 1e-15)),
      );
      expect(Object.hasOwn(ulpNoise.armor ?? {}, 'paidTonnage')).toBe(false);

      const matchingBus = await importPortableAerospace(
        appendArmorWeightTag(RAW_BUS, '11'),
      );
      expect(Object.hasOwn(matchingBus.armor ?? {}, 'paidTonnage')).toBe(false);

      const matchingIntrepid = await importPortableAerospace(
        appendArmorWeightTag(RAW_INTREPID, '20'),
      );
      expect(Object.hasOwn(matchingIntrepid.armor ?? {}, 'paidTonnage')).toBe(
        false,
      );

      // SI-bonus-only points (24 pts <= 4 * SI 6 -> 0t installed) with <armorWeight> 0 -> matching, omit
      const siBonusOnly = await importPortableAerospace(
        appendArmorWeightTag(
          replaceTag(RAW_DRAGONSTAR, 'armor', '6\n6\n6\n6'),
          '0',
        ),
      );
      expect(Object.hasOwn(siBonusOnly.armor ?? {}, 'paidTonnage')).toBe(false);
    });

    it('fails closed on invalid or negative Small Craft <armorWeight>', async () => {
      for (const bad of ['-0.5', '-1', 'NaN', 'Infinity', 'abc', '']) {
        const result = await importBLKDefinition(
          appendArmorWeightTag(RAW_DRAGONSTAR, bad),
        );
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.validationErrors?.join(' ')).toMatch(
            /armorWeight/i,
          );
        }
      }
    });

    it('ignores <armorWeight> on AeroSpaceFighter, ConvFighter, and FixedWingSupport BLKs', async () => {
      for (const blk of [RAW_AHAB, RAW_CONV_FIGHTER, RAW_KING_KARNOV]) {
        const def = await importPortableAerospace(
          appendArmorWeightTag(blk, '99.5'),
        );
        expect(Object.hasOwn(def.armor ?? {}, 'paidTonnage')).toBe(false);
      }
    });
  });

  describe('BLK export (BlkExportAerospace + BlkExportAerospaceMetadata)', () => {
    it('omits <armorWeight> for matching Small Craft states (including stock, ULP noise, and SI-bonus-only 0t)', async () => {
      for (const blk of [RAW_DRAGONSTAR, RAW_BUS, RAW_INTREPID]) {
        const state = mapAerospaceDefinitionToState(
          await importPortableAerospace(blk),
        );
        const exported = exportAerospaceUnit(state);
        expect(exported.success).toBe(true);
        expect(exported.content).not.toContain('<armorWeight>');
      }

      const dragonstar = mapAerospaceDefinitionToState(
        await importPortableAerospace(RAW_DRAGONSTAR),
      );

      // ULP noise around 16.5t must NOT emit <armorWeight>
      const noisy = exportAerospaceUnit({
        ...dragonstar,
        armorTonnage: 16.5 + 1e-15,
      });
      expect(noisy.success).toBe(true);
      expect(noisy.content).not.toContain('<armorWeight>');

      // SI-bonus-only points (<= 4 * 6 = 24) + paid 0t -> matching 0t, omit
      const store = createAerospaceStore(dragonstar);
      store.getState().clearAllArmor();
      store.getState().setArcArmor(AerospaceLocation.NOSE, 24);
      store.getState().setArmorTonnage(0);
      const siOnly = exportAerospaceUnit(store.getState());
      expect(siOnly.success).toBe(true);
      expect(siOnly.content).not.toContain('<armorWeight>');
    });

    it('emits <armorWeight> for divergent Small Craft states (including explicit 0, -0, clearAllArmor, SI change, and armor-type change)', async () => {
      const dragonstar = mapAerospaceDefinitionToState(
        await importPortableAerospace(RAW_DRAGONSTAR),
      );

      // Paid > installed
      const higherStore = createAerospaceStore(dragonstar);
      higherStore.getState().setArmorTonnage(18.5);
      const higherExport = exportAerospaceUnit(higherStore.getState());
      expect(higherExport.success).toBe(true);
      expect(higherExport.content).toContain(
        '<armorWeight>\n18.5\n</armorWeight>',
      );

      // Explicit 0 and -0 while installed is 16.5t
      for (const zero of [0, -0]) {
        const zeroExport = exportAerospaceUnit({
          ...dragonstar,
          armorTonnage: zero,
        });
        expect(zeroExport.success).toBe(true);
        expect(zeroExport.content).toContain(
          '<armorWeight>\n0\n</armorWeight>',
        );
      }

      // clearAllArmor keeps paid 16.5t while installed drops to 0t
      const clearedStore = createAerospaceStore(dragonstar);
      clearedStore.getState().clearAllArmor();
      const clearedExport = exportAerospaceUnit(clearedStore.getState());
      expect(clearedExport.success).toBe(true);
      expect(clearedExport.content).toContain(
        '<armorWeight>\n16.5\n</armorWeight>',
      );

      // setStructuralIntegrity(8): paid stays 16.5t while installed drops to 16.0t
      const siStore = createAerospaceStore(dragonstar);
      siStore.getState().setStructuralIntegrity(8);
      const siExport = exportAerospaceUnit(siStore.getState());
      expect(siExport.success).toBe(true);
      expect(siExport.content).toContain('<armorWeight>\n16.5\n</armorWeight>');

      // setArmorType(FERRO_FIBROUS_IS): paid stays 16.5t while installed drops to 15.0t
      const faStore = createAerospaceStore(dragonstar);
      faStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const faExport = exportAerospaceUnit(faStore.getState());
      expect(faExport.success).toBe(true);
      expect(faExport.content).toContain('<armorWeight>\n16.5\n</armorWeight>');

      // Trimming paid to match installed 15.0t omits <armorWeight> again
      faStore.getState().setArmorTonnage(15);
      const faMatched = exportAerospaceUnit(faStore.getState());
      expect(faMatched.success).toBe(true);
      expect(faMatched.content).not.toContain('<armorWeight>');
    });

    it('fails closed on invalid Small Craft armorTonnage during BLK export', async () => {
      const dragonstar = mapAerospaceDefinitionToState(
        await importPortableAerospace(RAW_DRAGONSTAR),
      );
      for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const exported = exportAerospaceUnit({
          ...dragonstar,
          armorTonnage: invalid,
        });
        expect(exported.success).toBe(false);
        expect(exported.errors.join(' ')).toMatch(/armorWeight/i);
      }
    });

    it('preserves divergent native ISmallCraft <armorWeight> (including 0) when unedited, omits matching, drops stale on edit, and fails closed on invalid', () => {
      const handler = new SmallCraftUnitHandler();

      // Unedited divergent 18.5t -> preserves <armorWeight>
      const divergentDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
      );
      const divergentUnit = handler.parse(divergentDoc).data!.unit;
      const divergentExport = blkExporter.export(divergentUnit);
      expect(divergentExport.success).toBe(true);
      expect(divergentExport.content).toContain(
        '<armorWeight>\n18.5\n</armorWeight>',
      );

      // Unedited explicit 0 -> preserves <armorWeight>\n0\n</armorWeight>
      const zeroDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '0'),
      );
      const zeroUnit = handler.parse(zeroDoc).data!.unit;
      const zeroExport = blkExporter.export(zeroUnit);
      expect(zeroExport.success).toBe(true);
      expect(zeroExport.content).toContain('<armorWeight>\n0\n</armorWeight>');

      // Matching 16.5t -> omits <armorWeight>
      const matchingDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '16.5'),
      );
      const matchingUnit = handler.parse(matchingDoc).data!.unit;
      const matchingExport = blkExporter.export(matchingUnit);
      expect(matchingExport.success).toBe(true);
      expect(matchingExport.content).not.toContain('<armorWeight>');

      // Edited armor facts on native ISmallCraft -> must NOT substitute stale native <armorWeight>
      const editedUnit = {
        ...divergentUnit,
        armorByArc: { ...divergentUnit.armorByArc, nose: 70 },
      };
      const editedExport = blkExporter.export(editedUnit);
      expect(editedExport.success).toBe(true);
      expect(editedExport.content).not.toContain('<armorWeight>');

      // Invalid native <armorWeight> -> fails closed at parse AND export
      const badDoc = parseBlkOrThrow(
        appendArmorWeightTag(RAW_DRAGONSTAR, '-3'),
      );
      const badParse = handler.parse(badDoc);
      expect(badParse.success).toBe(false);
      if (!badParse.success) {
        expect(badParse.error.errors.join(' ')).toMatch(/armorWeight/i);
      }
      const stockUnit = handler.parse(parseBlkOrThrow(RAW_DRAGONSTAR)).data!
        .unit;
      const badExport = blkExporter.export({
        ...stockUnit,
        nativeAerospaceConstruction: badDoc,
      });
      expect(badExport.success).toBe(false);
      expect(badExport.errors.join(' ')).toMatch(/armorWeight/i);
    });

    it('never emits <armorWeight> for AeroSpaceFighter, ConvFighter, or FixedWingSupport even when armorTonnage diverges (BLKFile.java:1371)', async () => {
      for (const blk of [RAW_AHAB, RAW_CONV_FIGHTER, RAW_KING_KARNOV]) {
        const base = mapAerospaceDefinitionToState(
          await importPortableAerospace(blk),
        );
        for (const paid of [0, base.armorTonnage + 5]) {
          const exported = exportAerospaceUnit({ ...base, armorTonnage: paid });
          expect(exported.success).toBe(true);
          expect(exported.content).not.toContain('<armorWeight>');
        }
      }
    });
  });

  describe('real cold BLK round-trips at native supported boundaries', () => {
    it.each([
      {
        label:
          'Dragonstar Spheroid IS AEROSPACE divergent paid 18.5t vs 16.5t installed',
        blk: appendArmorWeightTag(RAW_DRAGONSTAR, '18.5'),
        expectedPaid: 18.5,
        expectedInstalled: 16.5,
        expectTag: true,
      },
      {
        label:
          'Dragonstar Spheroid IS AEROSPACE explicit zero paid 0t vs 16.5t installed',
        blk: appendArmorWeightTag(RAW_DRAGONSTAR, '0'),
        expectedPaid: 0,
        expectedInstalled: 16.5,
        expectTag: true,
      },
      {
        label: 'Dragonstar cleared arcs (0/0/0/0) paid 16.5t vs 0t installed',
        blk: appendArmorWeightTag(
          replaceTag(RAW_DRAGONSTAR, 'armor', '0\n0\n0\n0'),
          '16.5',
        ),
        expectedPaid: 16.5,
        expectedInstalled: 0,
        expectTag: true,
      },
      {
        label:
          'Intrepid (2331) Aerodyne Primitive (40) redundant half-ton 20.5t vs 20.0t installed',
        blk: appendArmorWeightTag(RAW_INTREPID, '20.5'),
        expectedPaid: 20.5,
        expectedInstalled: 20,
        expectTag: true,
      },
      {
        label:
          'Bus S-7AC Clan hull cross-tech IS AEROSPACE divergent 12.5t vs 11.0t installed',
        blk: appendArmorWeightTag(RAW_BUS, '12.5'),
        expectedPaid: 12.5,
        expectedInstalled: 11,
        expectTag: true,
      },
      {
        label:
          'Dragonstar stock matching allocation omits <armorWeight> and armor.paidTonnage',
        blk: RAW_DRAGONSTAR,
        expectedPaid: 16.5,
        expectedInstalled: 16.5,
        expectTag: false,
      },
    ])(
      'round-trips idempotently: $label',
      async ({ blk, expectedPaid, expectedInstalled, expectTag }) => {
        // 1. Cold BLK -> portable UnitContract -> AerospaceState
        const firstDef = await importPortableAerospace(blk);
        expect(Object.hasOwn(firstDef.armor ?? {}, 'paidTonnage')).toBe(
          expectTag,
        );
        if (expectTag) {
          expect(firstDef.armor?.paidTonnage).toBe(expectedPaid);
        }

        const firstState = mapAerospaceDefinitionToState(firstDef);
        expect(firstState.armorTonnage).toBe(expectedPaid);
        const firstEditorMass = computeAerospaceEditorMass(firstState);
        expect(firstEditorMass.available).toBe(true);
        if (firstEditorMass.available) {
          expect(firstEditorMass.terms.getWeightArmor).toBe(expectedPaid);
        }

        // 2. AerospaceState -> native BLK export -> BlkParserService -> source mass & armor
        const firstExport = exportAerospaceUnit(firstState);
        expect(firstExport.success).toBe(true);
        const firstBlk = firstExport.content!;
        expect(firstBlk.includes('<armorWeight>')).toBe(expectTag);
        if (expectTag) {
          expect(firstBlk).toContain(
            `<armorWeight>\n${expectedPaid}\n</armorWeight>`,
          );
        }

        const parsedDoc = parseBlkOrThrow(firstBlk);
        const sourceArmor = resolveAerospaceSourceArmor(parsedDoc);
        expect(sourceArmor.supported).toBe(true);
        if (sourceArmor.supported) {
          expect(sourceArmor.weight).toBe(expectedPaid);
          expect(sourceArmor.allocatedWeight).toBe(expectedInstalled);
        }
        const sourceMass = computeAerospaceConstructionMass(parsedDoc);
        expect(sourceMass?.available).toBe(true);
        if (sourceMass?.available) {
          expect(sourceMass.terms.getWeightArmor).toBe(expectedPaid);
        }

        // 3. Second cold import -> reopen -> second export (idempotence proof)
        const secondDef = await importPortableAerospace(firstBlk);
        expect(Object.hasOwn(secondDef.armor ?? {}, 'paidTonnage')).toBe(
          expectTag,
        );
        if (expectTag) {
          expect(secondDef.armor?.paidTonnage).toBe(expectedPaid);
        }
        const secondState = mapAerospaceDefinitionToState(secondDef);
        expect(secondState.armorTonnage).toBe(expectedPaid);

        const secondExport = exportAerospaceUnit(secondState);
        expect(secondExport.success).toBe(true);
        expect(secondExport.content).toBe(firstBlk);
      },
    );
  });
});
