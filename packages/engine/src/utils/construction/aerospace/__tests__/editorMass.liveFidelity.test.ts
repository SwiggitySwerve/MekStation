/**
 * Focused fidelity tests for live aerospace editor mass, BLK import, and BLK
 * export across explicit zeros, unknown/sparse inputs, bay-edit invalidation,
 * live-state precedence over sourceOnly overrides, Mixed armor tech sides,
 * ConvFighter VSTOL, Primitive originalBuildYear, and Omni FWS fire control.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKFile.java:858-923,1285-1287,1307-1318,1951-1958`
 * - `BLKConvFighterFile.java:165-167`
 * - `BLKFixedWingSupportFile.java:132-147,170-172`
 * - `BLKSmallCraftFile.java:68-70,102-108,154-166,195`
 * - `Entity.java:351,17917-17922`; `Aero.java:437-439`; `TestAero.java:473-480`
 */

import fs from 'node:fs';
import path from 'node:path';

import { exportAerospace } from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import fixedWingFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { PINNED_BLKS } from '@/services/units/unitLoaderService/__tests__/aerospaceNumericRoundTrip.fixtures';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import { computeAerospaceEditorMass } from '../editorMass';
import { computeAerospaceConstructionMass } from '../sourceMass';

const parser = new BlkParserService();

function loadCatalogState(fileName: string) {
  const parsed = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace', fileName),
        'utf8',
      ),
    ),
  );
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return mapAerospaceDefinitionToState(parsed);
}

async function importAerospaceBlk(content: string) {
  const imported = await importBLKDefinition(content);
  if (!imported.success) {
    throw new Error(
      `BLK import failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error('Expected aerospace definition from BLK import');
  }
  return {
    definition: imported.data.definition as AerospaceDefinition,
    state: mapAerospaceDefinitionToState(imported.data.definition),
  };
}

function parseBlkOrThrow(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

describe('aerospace live-state, explicit-zero, sparse, bay-edit, and BLK fidelity', () => {
  describe('explicit zero facts vs unknown/sparse facts', () => {
    it('retains explicit zero SmallCraft designType, lifeBoats, escapePods, and zero-ton quarters across import, editor mass, and export', async () => {
      const zeroSmallCraftBlk = PINNED_BLKS.dragonstar3060.content
        .replace(
          /<designtype>\s*1\s*<\/designtype>/,
          '<designtype>\n0\n</designtype>',
        )
        .replace(
          /steeragequarters:20\.0:0:-1::-1:0/,
          'steeragequarters:0.0:0:-1::-1:0',
        );

      const { definition, state } = await importAerospaceBlk(zeroSmallCraftBlk);
      expect(definition.designType).toBe(0);
      expect(definition.lifeBoats).toBe(0);
      expect(definition.escapePods).toBe(0);
      expect(state.designType).toBe(0);
      expect(state.lifeBoats).toBe(0);
      expect(state.escapePods).toBe(0);

      // Live explicit zeros must win over conflicting sourceOnly values.
      const mass = computeAerospaceEditorMass(state, {
        sourceOnly: {
          designType: 1,
          lifeBoat: 4,
          escapePod: 3,
          transporters: ['steeragequarters:20.0:0:-1::-1:0'],
        },
      });
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.document.designType).toBe(0);
      expect(mass.document.lifeBoat).toBe(0);
      expect(mass.document.escapePod).toBe(0);
      expect(mass.terms.getWeightMisc).toBe(0);
      expect(mass.terms.getWeightQuarters).toBe(0);
      expect(mass.used).toBe(130);

      const exported = exportAerospace(state);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.designType).toBe(0);
      expect(doc.lifeBoat).toBe(0);
      expect(doc.escapePod).toBe(0);
      expect(doc.transporters).toContain('steeragequarters:0.0:0:-1::-1:0');
    });

    it('keeps sparse SmallCraft unknown metadata undefined across import, editor mass, and export without fabricating zeros', async () => {
      const sparseBlk = PINNED_BLKS.dragonstar3060.content
        .replace(/<designtype>[\s\S]*?<\/designtype>\s*/g, '')
        .replace(/<life_boat>[\s\S]*?<\/life_boat>\s*/g, '')
        .replace(/<escape_pod>[\s\S]*?<\/escape_pod>\s*/g, '')
        .replace(/<originalBuildYear>[\s\S]*?<\/originalBuildYear>\s*/g, '');

      const { definition, state } = await importAerospaceBlk(sparseBlk);
      expect(definition.designType).toBeUndefined();
      expect(definition.lifeBoats).toBeUndefined();
      expect(definition.escapePods).toBeUndefined();
      expect(definition.originalBuildYear).toBeUndefined();
      expect(state.designType).toBeUndefined();
      expect(state.lifeBoats).toBeUndefined();
      expect(state.escapePods).toBeUndefined();
      expect(state.originalBuildYear).toBeUndefined();

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.document.designType).toBeUndefined();
      expect(mass.document.lifeBoat).toBeUndefined();
      expect(mass.document.escapePod).toBeUndefined();
      expect(mass.document.originalBuildYear).toBeUndefined();

      const exported = exportAerospace(state);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.designType).toBeUndefined();
      expect(doc.lifeBoat).toBeUndefined();
      expect(doc.escapePod).toBeUndefined();
      expect(doc.originalBuildYear).toBeUndefined();
    });

    it('retains explicit zero FWS armorTechRating (A=0) and baseChassisFireConWeight (0) over stale sourceOnly overrides', () => {
      const base = createDefaultAerospaceState({
        name: 'Omni Zero FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const state = {
        ...base,
        isOmni: true,
        barRating: 2,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 0,
        baseChassisFireConWeight: 0,
        armorAllocation: { ...base.armorAllocation, Nose: 10 },
      };

      const mass = computeAerospaceEditorMass(state, {
        sourceOnly: {
          armorTechRating: 4,
          baseChassisFireConWeight: 5.5,
        },
      });
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.document.rawTags.armor_tech_rating).toBe('0');
      expect(mass.document.rawTags.baseChassisFireConWeight).toBe('0');
      expect(mass.terms.getWeightMiscEquip).toBe(0);

      const exported = exportAerospace(state);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.rawTags.armor_tech_rating).toBe('0');
      expect(doc.rawTags.baseChassisFireConWeight).toBe('0');
    });

    it('refuses Mixed Tech aerospace BLK export with unknown chassisTechBase and invalid smallCraftArmorType', () => {
      const mixedUnknown = {
        ...createDefaultAerospaceState({
          name: 'Mixed Unknown',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: undefined,
      };
      const mixedResult = exportAerospace(mixedUnknown);
      expect(mixedResult.success).toBe(false);
      expect(mixedResult.errors.join(' ')).toMatch(/chassisTechBase/i);

      const badSmallCraftArmor = {
        ...createDefaultAerospaceState({
          name: 'Bad SC Armor',
          tonnage: 100,
          techBase: TechBase.INNER_SPHERE,
          isSmallCraft: true,
        }),
        smallCraftArmorType: 'BOGUS_SMALL_CRAFT_ARMOR',
      };
      const scResult = exportAerospace(badSmallCraftArmor);
      expect(scResult.success).toBe(false);
      expect(scResult.errors.join(' ')).toMatch(
        /Unsupported SmallCraft armor/i,
      );
    });
  });

  describe('stale raw transporter exclusion after bay edits', () => {
    it('excludes stale raw FWS bay lines in editor mass and BLK export when bays are edited or cleared', async () => {
      const { state } = await importAerospaceBlk(
        PINNED_BLKS.kingKarnovKc6.content,
      );

      // Edit bay capacity 59.5 -> 20 while stale transporters still holds 59.5
      const editedBaysState = {
        ...state,
        bays: [{ type: BayType.CARGO, capacity: 20, doors: 1, bayNumber: 1 }],
      };
      const editedMass = computeAerospaceEditorMass(editedBaysState);
      expect(editedMass.available).toBe(false);
      if (!editedMass.available) {
        expect(editedMass.status).toBe('incomplete');
        expect(editedMass.gaps.map((g) => g.code)).toContain(
          'lossy-transport-bays',
        );
        expect(editedMass.terms?.getWeightCarryingSpace).toBeUndefined();
      }

      const editedBlk = exportAerospace(editedBaysState);
      expect(editedBlk.success).toBe(true);
      const editedDoc = parseBlkOrThrow(editedBlk.content!);
      expect(editedDoc.transporters).toEqual(['cargobay:20:1:1::-1:0']);
      expect(editedDoc.transporters).not.toContain('cargobay:59.5:1:1::-1:0');

      // Clear all bays -> stale raw bay line excluded, 0t carrying space, no gap
      const clearedBaysState = { ...state, bays: [] };
      const clearedMass = computeAerospaceEditorMass(clearedBaysState);
      expect(clearedMass.available).toBe(true);
      if (clearedMass.available) {
        expect(clearedMass.terms.getWeightCarryingSpace).toBe(0);
        expect(clearedMass.used).toBe(140.5);
        expect(clearedMass.remaining).toBe(59.5);
      }

      const clearedBlk = exportAerospace(clearedBaysState);
      expect(clearedBlk.success).toBe(true);
      const clearedDoc = parseBlkOrThrow(clearedBlk.content!);
      expect(clearedDoc.transporters).toBeUndefined();
    });

    it('excludes stale SmallCraft bay lines after bay edits while preserving live quarters lines', async () => {
      const { state } = await importAerospaceBlk(
        PINNED_BLKS.dragonstar3060.content,
      );
      const editedBaysState = {
        ...state,
        bays: [{ type: BayType.CARGO, capacity: 10, doors: 1, bayNumber: 1 }],
      };

      const mass = computeAerospaceEditorMass(editedBaysState);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toEqual(['lossy-transport-bays']);
        expect(mass.terms?.getWeightQuarters).toBe(20);
        expect(mass.terms?.getWeightCarryingSpace).toBeUndefined();
      }

      const exported = exportAerospace(editedBaysState);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.transporters).toContain('steeragequarters:20.0:0:-1::-1:0');
      expect(doc.transporters).toContain('cargobay:10:1:1::-1:0');
      expect(doc.transporters).not.toContain('battlearmorbay:3.0:2:1::-1:0');
      expect(doc.transporters).not.toContain('cargobay:4.5:0:6::-1:0');
    });
  });

  describe('additional pinned BLK round-trips and single-owner mappings', () => {
    it('accounts for both Goth D coolant pods in ammo even when the total stays the same', () => {
      // MegaMek 48fcb2f64 AmmoType.java:15410-15423 and TestEntity.java:753-770.
      // mm-data 50f7efef Goth D.blk, two Coolant Pod:OMNI mounts.
      const craft = loadCatalogState('Goth D.json');
      const mass = computeAerospaceEditorMass(craft);
      expect(mass).toMatchObject({
        available: true,
        exact: 60,
        terms: { getWeightAmmo: 5, getWeightMiscEquip: 4 },
      });
    });

    it('exports and re-imports Mixed Tech opposite-side armor (Clan chassis + IS Ferro-Aluminum)', async () => {
      const goth = loadCatalogState('Goth D.json');
      const store = createAerospaceStore(goth);
      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const edited = store.getState();

      const exported = exportAerospace(edited);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.armorType).toBe(19);
      expect(doc.armorTech).toBe(1);

      const blkMass = computeAerospaceConstructionMass(doc);
      expect(blkMass?.available).toBe(true);
      if (blkMass?.available) {
        // 230 pts / 17.92 (IS Ferro-Aluminum) = 12.835 -> 13.0t (Clan would be 12.0t)
        expect(blkMass.terms.getWeightArmor).toBe(13);
      }

      const { state: reimported } = await importAerospaceBlk(exported.content!);
      expect(reimported.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
    });

    it('round-trips ConvFighter VSTOL flag through BLK import, editor mass, live false override, and BLK export', async () => {
      const vstolBlk =
        PINNED_BLKS.ahab443.content
          .replace(
            /<UnitType>\s*AeroSpaceFighter\s*<\/UnitType>/,
            '<UnitType>\nConvFighter\n</UnitType>',
          )
          .replace(
            /<engine_type>\s*0\s*<\/engine_type>/,
            '<engine_type>\n1\n</engine_type>',
          ) + '\n<vstol>\n1\n</vstol>\n';

      const { definition, state } = await importAerospaceBlk(vstolBlk);
      expect(definition.vstol).toBe(true);
      expect(state.vstol).toBe(true);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      // ceilHalf(0.05 * 90) = 4.5t (TestAero.java:473-480)
      expect(mass.terms.getWeightMisc).toBe(4.5);

      // Live explicit vstol: false overrides stale sourceOnly.vstol: true
      const disabledMass = computeAerospaceEditorMass(
        { ...state, vstol: false },
        { sourceOnly: { vstol: true } },
      );
      expect(disabledMass.available).toBe(true);
      if (disabledMass.available) {
        expect(disabledMass.terms.getWeightMisc).toBe(0);
      }

      const exported = exportAerospace(state);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.rawTags.vstol).toBe('1');
    });

    it('round-trips SmallCraft originalBuildYear (2331) through BLK import, editor mass, and BLK export', async () => {
      const primitiveBlk =
        PINNED_BLKS.dragonstar3060.content +
        '\n<originalBuildYear>\n2331\n</originalBuildYear>\n';
      const { definition, state } = await importAerospaceBlk(primitiveBlk);
      expect(definition.originalBuildYear).toBe(2331);
      expect(state.originalBuildYear).toBe(2331);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      // Primitive 2331 engine multiplier increases 49t -> 69t
      expect(mass.terms.getWeightEngine).toBeGreaterThan(49);

      const exported = exportAerospace(state);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.originalBuildYear).toBe(2331);
    });

    it('round-trips Omni FWS baseChassisFireConWeight without sourceOnly across editor mass and BLK export', async () => {
      const zugvogelRow = fixedWingFixtures.rows.find((row) =>
        row.path.endsWith('Zugvogel Omni Support Aircraft Prime.blk'),
      );
      if (!zugvogelRow) throw new Error('Missing Zugvogel fixture');

      const { state } = await importAerospaceBlk(zugvogelRow.content);
      expect(state.baseChassisFireConWeight).toBe(5.5);

      const store = createAerospaceStore(state);
      store.getState().setBaseChassisFireConWeight(3.5);
      const edited = store.getState();

      const mass = computeAerospaceEditorMass(edited);
      expect(mass.available).toBe(true);
      if (mass.available) {
        expect(mass.document.rawTags.baseChassisFireConWeight).toBe('3.5');
      }

      const exported = exportAerospace(edited);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.rawTags.baseChassisFireConWeight).toBe('3.5');
    });

    it('delegates BLK export engine resolution to engineRating.ts for Mixed Clan chassis XL and diverged Fusion edits', () => {
      const mixedClanXl = {
        ...createDefaultAerospaceState({
          name: 'Mixed Clan XL',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: TechBase.CLAN,
        engineType: EngineType.STANDARD,
        aerospaceEngineType: AerospaceEngineType.XL,
      };
      const xlExport = exportAerospace(mixedClanXl);
      expect(xlExport.success).toBe(true);
      const xlDoc = parseBlkOrThrow(xlExport.content!);
      expect(xlDoc.engineType).toBe(2);
      expect(xlDoc.rawTags.clan_engine).toBe('true');

      const divergedFusion = {
        ...createDefaultAerospaceState({
          name: 'Diverged Fusion',
          tonnage: 50,
          techBase: TechBase.CLAN,
        }),
        aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.FUSION,
      };
      const fusionExport = exportAerospace(divergedFusion);
      expect(fusionExport.success).toBe(true);
      const fusionDoc = parseBlkOrThrow(fusionExport.content!);
      expect(fusionDoc.engineType).toBe(0);
    });
  });
});
