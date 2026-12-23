/**
 * FixedWingSupport Phase 2 armor material, side, protection, and BAR split flow:
 * native BLK import -> aerospace definition mapper -> store & duplication ->
 * live editor mass -> BLK export -> BLK reimport.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKFixedWingSupportFile.java:73-177` (`loadSVArmor`, tech ratings, 4-arc armor)
 *   - `BLKFile.java:484-532,1950-1959` (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `FixedWingSupport.java:65-114` (`barRating` zero-init, `hasBARArmor` checks material)
 *   - `Entity.java:13133-13164` (`getArmorWeight`)
 *   - `ArmorType.java:61,70-102,301-335,545-785,920-1166,1837-2084`
 *   - `TestSupportVehicle.java:556-575,630-639,1057-1075,1284-1303`
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `SVArmorTab.java:132-145,289-331`, `MVFArmorView.java:225,268-277,298-308`
 */

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnsupportedUnitConfigurationError } from '@/services/units/unitLoaderService/movementConfiguration';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  duplicateAerospace,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import {
  aerospaceEditorSchema,
  serializeAerospaceArmorIdentity,
} from '@/types/unit/AerospaceSerialization';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { computeFixedWingSupportWeight } from '@/utils/construction/aerospace/fixedWingSupportWeight';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

const parser = new BlkParserService();

function buildFwsBlk(
  overrides: Readonly<Record<string, string | undefined>> = {},
): string {
  const tags: Record<string, string | undefined> = {
    BlockVersion: '1',
    Version: 'MAM0',
    UnitType: 'FixedWingSupport',
    Name: 'Phase2 Probe FWS',
    Model: 'P2-1',
    year: '3145',
    type: 'IS Level 3',
    motion_type: 'Aerodyne',
    Tonnage: '50',
    SafeThrust: '4',
    engine_type: '0',
    heatsinks: '0',
    sink_type: '0',
    fuel: '10',
    structural_tech_rating: '3',
    engine_tech_rating: '3',
    armor_tech_rating: '3',
    armor: '16\n0\n0\n0',
    'Body Equipment': 'Armored Chassis',
    ...overrides,
  };
  return Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `<${key}>\n${value}\n</${key}>`)
    .join('\n\n');
}

async function importFwsOrThrow(blkText: string): Promise<AerospaceDefinition> {
  const result = await importBLKDefinition(blkText);
  if (!result.success) {
    throw new Error(
      `Expected FWS BLK import success: ${result.error.message} (${result.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily('aerospace', result.data.definition)) {
    throw new Error('Expected aerospace definition');
  }
  return result.data.definition;
}

function parseBlkOrThrow(blkText: string) {
  const parsed = parser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

describe('FixedWingSupport armor material, side, protection, and BAR split flow', () => {
  beforeEach(() => {
    clearAllAerospaceStores();
    localStorage.clear();
  });

  afterEach(() => {
    clearAllAerospaceStores();
  });

  // BLKFile.java:501-525 and ArmorType.java:96-101. Exercise the actual
  // custom-library and draft serializers, including overrides on pure chassis.
  it.each([
    ['IS Level 3', '1', '2', 'CLAN', ArmorTypeEnum.FERRO_FIBROUS_CLAN],
    [
      'Mixed (IS Chassis) Advanced',
      '1',
      '2',
      'CLAN',
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    ],
    ['Clan Level 3', '1', '1', 'INNER_SPHERE', ArmorTypeEnum.FERRO_FIBROUS_IS],
    ['IS Level 3', '2', '2', 'CLAN', ArmorTypeEnum.REACTIVE_CLAN],
    ['IS Level 3', '3', '2', 'CLAN', ArmorTypeEnum.REFLECTIVE_CLAN],
    ['Clan Level 3', '2', '1', 'INNER_SPHERE', ArmorTypeEnum.REACTIVE],
    ['Clan Level 3', '3', '1', 'INNER_SPHERE', ArmorTypeEnum.REFLECTIVE],
    ['IS Level 3', '10', undefined, undefined, ArmorTypeEnum.COMMERCIAL],
    ['IS Level 3', '0', undefined, undefined, ArmorTypeEnum.STANDARD],
    ['IS Level 3', '43', undefined, undefined, ArmorTypeEnum.STANDARD],
  ] as const)(
    'retains %s armor %s and its separate protection through draft, library, and re-export',
    async (type, code, level, side, armorType) => {
      const source = buildFwsBlk({
        type,
        armor_type: code,
        armor_tech_level: level,
        barrating: '7',
      });
      const state = mapAerospaceDefinitionToState(
        await importFwsOrThrow(source),
      );
      const store = createAerospaceFromFullState(state);
      const id = store.getState().id;
      const identity = {
        id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      };
      const before = computeAerospaceEditorMass(state);
      if (!before.available) throw new Error('Initial mass unavailable');
      clearAllAerospaceStores(false);
      const draft = hydrateOrCreateAerospace(id, {
        name: 'Fallback',
        tonnage: 40,
        techBase: TechBase.INNER_SPHERE,
      }).getState();
      const saved = JSON.parse(
        JSON.stringify(serializeCustomAerospaceState(draft, identity)),
      );
      if (!isDefinitionForFamily('aerospace', saved))
        throw new Error('Missing aerospace save');
      const reopened = mapAerospaceDefinitionToState(saved);
      const exported = exportAerospaceUnit(reopened);
      expect(exported.errors).toEqual([]);
      const reimported = mapAerospaceDefinitionToState(
        await importFwsOrThrow(exported.content!),
      );
      for (const current of [draft, reopened, reimported]) {
        expect(current.usesBarArmor).toBe(code === '43');
        expect(current.barMaterialRating).toBe(code === '43' ? 2 : undefined);
        expect(current.barRating).toBe(7);
        expect(current.armorType).toBe(armorType);
        const result = computeAerospaceEditorMass(current);
        if (!result.available) throw new Error('Reopened mass unavailable');
        expect(result.terms.getWeightArmor).toBe(before.terms.getWeightArmor);
      }
      expect(saved.componentTechBases?.armor).toBe(side);
    },
  );

  describe('non-BAR uniform materials, protection rating, and absence round-trip', () => {
    it('preserves Commercial (10) with explicit barrating=5 at Tech A through import -> mapper -> editor mass -> BLK reimport', async () => {
      const blk = buildFwsBlk({
        armor_type: '10',
        barrating: '5',
        armor_tech_rating: '0',
        armor: '24\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor).toMatchObject({
        type: 'COMMERCIAL',
        barRating: 5,
      });
      expect(def.armor).not.toHaveProperty('barMaterialRating');

      const state = mapAerospaceDefinitionToState(def);
      expect(state.armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(state.usesBarArmor).toBe(false);
      expect(state.barRating).toBe(5);
      expect(state.barMaterialRating).toBeUndefined();
      // 24 pts / 24 pts/t = 1.0 t (BAR 5 at Tech A would be invalid/0)
      expect(state.armorTonnage).toBe(1);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.terms.getWeightArmor).toBe(1);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      const exportedDoc = parseBlkOrThrow(exported.content!);
      expect(exportedDoc.armorType).toBe(10);
      expect(exportedDoc.barRating).toBe(5);

      const reimported = await importFwsOrThrow(exported.content!);
      expect(reimported.armor).toMatchObject({
        type: 'COMMERCIAL',
        barRating: 5,
      });
      expect(reimported.armor).not.toHaveProperty('barMaterialRating');
      const reopened = mapAerospaceDefinitionToState(reimported);
      expect(reopened.armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(reopened.usesBarArmor).toBe(false);
      expect(reopened.barRating).toBe(5);
      expect(reopened.armorTonnage).toBe(1);
    });

    it('preserves Commercial (10) with absent barrating on <5t FWS (kg rounding) without inventing barRating or requiring armorTechRating', async () => {
      const blk = buildFwsBlk({
        Tonnage: '4.999',
        armor_type: '10',
        armor_tech_rating: undefined,
        armor: '13\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor?.type).toBe('COMMERCIAL');
      expect(def.armor?.barRating).toBeUndefined();

      const state = mapAerospaceDefinitionToState(def);
      expect(state.armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(state.usesBarArmor).toBe(false);
      expect(state.barRating).toBeUndefined();
      // 13 / 24 = 0.54166... -> ceil kg = 0.542 t
      expect(state.armorTonnage).toBe(0.542);

      // Even if armorTechRating is cleared in editor, non-BAR mass stays available
      const mass = computeAerospaceEditorMass({
        ...state,
        armorTechRating: undefined,
      });
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.terms.getWeightArmor).toBe(0.542);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      expect(exported.content).not.toContain('<barrating>');
      const exportedDoc = parseBlkOrThrow(exported.content!);
      expect(exportedDoc.armorType).toBe(10);
      expect(exportedDoc.barRating).toBeUndefined();
    });

    it('distinguishes non-BAR Standard (0) with barrating=10 from BAR 10 material (51) through the entire pipeline', async () => {
      const blk = buildFwsBlk({
        armor_type: '0',
        barrating: '10',
        armor_tech_rating: '3',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor).toMatchObject({
        type: 'STANDARD',
        barRating: 10,
      });
      expect(def.armor).not.toHaveProperty('barMaterialRating');

      const state = mapAerospaceDefinitionToState(def);
      expect(state.armorType).toBe(ArmorTypeEnum.STANDARD);
      expect(state.usesBarArmor).toBe(false);
      expect(state.barRating).toBe(10);
      expect(state.barMaterialRating).toBeUndefined();
      // Standard 16 pts = 1.0 t (BAR 10 Tech D would be 16 * 0.063 = 1.008 -> 1.5 t)
      expect(state.armorTonnage).toBe(1);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.terms.getWeightArmor).toBe(1);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      const exportedDoc = parseBlkOrThrow(exported.content!);
      expect(exportedDoc.armorType).toBe(0);
      expect(exportedDoc.barRating).toBe(10);

      const reimported = await importFwsOrThrow(exported.content!);
      const reopened = mapAerospaceDefinitionToState(reimported);
      expect(reopened.armorType).toBe(ArmorTypeEnum.STANDARD);
      expect(reopened.usesBarArmor).toBe(false);
      expect(reopened.barRating).toBe(10);
      expect(reopened.armorTonnage).toBe(1);
    });

    it.each([
      ['Industrial (14)', '14', ArmorTypeEnum.INDUSTRIAL, 11, 1.027],
      ['Heavy Industrial (15)', '15', ArmorTypeEnum.HEAVY_INDUSTRIAL, 16, 1],
      ['Hardened (4)', '4', ArmorTypeEnum.HARDENED, 16, 2],
      ['Heat-Dissipating (24)', '24', ArmorTypeEnum.HEAT_DISSIPATING, 11, 1.1],
      [
        'Impact-Resistant (25)',
        '25',
        ArmorTypeEnum.IMPACT_RESISTANT,
        15,
        1.072,
      ],
      ['Primitive (17)', '17', ArmorTypeEnum.PRIMITIVE, 11, 1.027],
    ] as const)(
      'preserves non-BAR %s material and exact <5t density through import -> editor mass -> BLK reimport',
      async (_label, code, expectedEnum, pts, expectedMass) => {
        const blk = buildFwsBlk({
          Tonnage: '4.999',
          armor_type: code,
          armor: `${pts}\n0\n0\n0`,
        });

        const def = await importFwsOrThrow(blk);
        const state = mapAerospaceDefinitionToState(def);
        expect(state.armorType).toBe(expectedEnum);
        expect(state.usesBarArmor).toBe(false);
        expect(state.barRating).toBeUndefined();

        const mass = computeAerospaceEditorMass(state);
        expect(mass.available).toBe(true);
        if (!mass.available) return;
        expect(mass.terms.getWeightArmor).toBe(expectedMass);

        const exported = exportAerospaceUnit(state);
        expect(exported.success).toBe(true);
        const exportedDoc = parseBlkOrThrow(exported.content!);
        expect(exportedDoc.armorType).toBe(Number(code));
        expect(exportedDoc.barRating).toBeUndefined();

        const reimported = await importFwsOrThrow(exported.content!);
        const reopened = mapAerospaceDefinitionToState(reimported);
        expect(reopened.armorType).toBe(expectedEnum);
        expect(reopened.usesBarArmor).toBe(false);
      },
    );
  });

  describe('non-BAR armor side preservation via componentTechBases.armor', () => {
    it.each([
      [
        'IS chassis + Clan armor_tech_level=2 FF (1)',
        'IS Level 3',
        '1',
        { armor_tech_level: '2' },
        'CLAN',
        ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        0.99,
      ],
      [
        'Mixed (IS Chassis) + Clan armor_tech_level=2 FF (1)',
        'Mixed (IS Chassis) Advanced',
        '1',
        { armor_tech_level: '2' },
        'CLAN',
        ArmorTypeEnum.FERRO_FIBROUS_CLAN,
        0.99,
      ],
      [
        'Clan chassis + IS armor_tech_level=1 FF (1)',
        'Clan Level 3',
        '1',
        { armor_tech_level: '1' },
        'INNER_SPHERE',
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        1.061,
      ],
      [
        'Clan chassis + explicit armor_tech_level=-1 FF (1)',
        'Clan Level 3',
        '1',
        { armor_tech_level: '-1' },
        'INNER_SPHERE',
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        1.061,
      ],
      [
        'IS chassis ignores legacy armor_tech=2 on FA (19)',
        'IS Level 3',
        '19',
        { armor_tech: '2' },
        undefined,
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        1.061,
      ],
      [
        'Clan chassis + armor_tech_level=1 beats legacy armor_tech=2 FF (1)',
        'Clan Level 3',
        '1',
        { armor_tech_level: '1', armor_tech: '2' },
        'INNER_SPHERE',
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        1.061,
      ],
    ] as const)(
      'resolves armor side for %s through import -> mapper -> editor mass -> BLK reimport',
      async (
        _label,
        typeHeader,
        code,
        techTags,
        expectedSide,
        expectedEnum,
        expectedSmallTons,
      ) => {
        const blk = buildFwsBlk({
          Tonnage: '4.999',
          type: typeHeader,
          armor_type: code,
          armor: '19\n0\n0\n0',
          ...techTags,
        });

        const def = await importFwsOrThrow(blk);
        expect(def.componentTechBases?.armor).toBe(expectedSide);

        const state = mapAerospaceDefinitionToState(def);
        expect(state.armorType).toBe(expectedEnum);
        expect(state.usesBarArmor).toBe(false);
        expect(state.armorTonnage).toBe(expectedSmallTons);

        const mass = computeAerospaceEditorMass(state);
        expect(mass.available).toBe(true);
        if (!mass.available) return;
        expect(mass.terms.getWeightArmor).toBe(expectedSmallTons);

        const exported = exportAerospaceUnit(state);
        expect(exported.success).toBe(true);
        const reimported = await importFwsOrThrow(exported.content!);
        expect(reimported.componentTechBases?.armor).toBe(expectedSide);
        const reopened = mapAerospaceDefinitionToState(reimported);
        expect(reopened.armorType).toBe(expectedEnum);
        expect(reopened.armorTonnage).toBe(expectedSmallTons);

        const reopenedMass = computeAerospaceEditorMass(reopened);
        expect(reopenedMass.available).toBe(true);
        if (!reopenedMass.available) return;
        expect(reopenedMass.terms.getWeightArmor).toBe(expectedSmallTons);
      },
    );

    it('ignores malformed legacy armor_tech through native export as loadSVArmor does', async () => {
      const source = buildFwsBlk({ armor_type: '1', armor_tech: 'bad' });
      const def = await importFwsOrThrow(source);
      expect(def.componentTechBases?.armor).toBeUndefined();
      const parsed = new FixedWingSupportUnitHandler().parse(
        parseBlkOrThrow(source),
      );
      if (!parsed.success) throw new Error('Expected FWS to load');
      const exported = exportAerospaceUnit(parsed.data.unit);
      expect(exported.errors).toEqual([]);
      expect(exported.content).not.toContain('<armor_tech_level>');
    });

    it('preserves Clan Reactive (2, armor_tech_level=2) on IS chassis through import -> mapper -> BLK reimport', async () => {
      const blk = buildFwsBlk({
        type: 'IS Level 3',
        armor_type: '2',
        armor_tech_level: '2',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor?.type).toBe('REACTIVE');
      expect(def.componentTechBases?.armor).toBe('CLAN');

      const state = mapAerospaceDefinitionToState(def);
      expect(state.armorType).toBe(ArmorTypeEnum.REACTIVE_CLAN);
      expect(state.usesBarArmor).toBe(false);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      const reimported = await importFwsOrThrow(exported.content!);
      expect(reimported.componentTechBases?.armor).toBe('CLAN');
      expect(mapAerospaceDefinitionToState(reimported).armorType).toBe(
        ArmorTypeEnum.REACTIVE_CLAN,
      );
    });

    it('refuses Mixed Tech FWS with side-dependent armor when neither armor nor chassis side is stated', () => {
      const mixedUnknown = UnitContract.parse({
        schemaVersion: '1.0.0',
        id: 'mixed-unknown-fws',
        chassis: 'Unknown Mixed FWS',
        model: 'UM-1',
        variant: 'UM-1',
        era: 'DARK_AGE',
        family: 'aerospace',
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        subType: 'FixedWingSupport',
        isFixedWingSupport: true,
        year: 3145,
        tonnage: 50,
        techBase: 'MIXED',
        rulesLevel: 'ADVANCED',
        motionType: 'AERODYNE',
        movement: { safeThrust: 4, maxThrust: 6 },
        fuel: 10,
        structuralIntegrity: 4,
        engine: { type: 'FUSION', rating: 200 },
        heatSinks: { type: 'SINGLE', count: 0 },
        cockpit: 'STANDARD',
        armor: {
          type: 'FERRO_FIBROUS',
          byArc: { NOSE: 19, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
        equipment: [],
      });
      if (!isDefinitionForFamily('aerospace', mixedUnknown)) {
        throw new Error('Expected aerospace definition');
      }

      expect(() => mapAerospaceDefinitionToState(mixedUnknown)).toThrow(
        UnsupportedUnitConfigurationError,
      );
    });

    it('fails closed on malformed armor_tech_level in FWS BLK import', async () => {
      const blk = buildFwsBlk({
        armor_type: '1',
        armor_tech_level: 'not-a-number',
        armor_tech: '2',
      });
      const result = await importBLKDefinition(blk);
      expect(result.success).toBe(false);
    });
  });

  describe('BAR material differing from protection and BAR material without protection', () => {
    it('preserves BAR 10 material (51) with barrating=6 through import -> mapper -> editor mass -> BLK reimport', async () => {
      const blk = buildFwsBlk({
        armor_type: '51',
        barrating: '6',
        armor_tech_rating: '3',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor).toMatchObject({
        type: 'BAR',
        barRating: 6,
        barMaterialRating: 10,
      });
      expect(resolveBarMaterialRating(def.armor!)).toBe(10);

      const state = mapAerospaceDefinitionToState(def);
      expect(state.usesBarArmor).toBe(true);
      expect(state.barRating).toBe(6);
      expect(state.barMaterialRating).toBe(10);
      // BAR 10 Tech D = 0.063 t/pt -> 16 * 0.063 = 1.008 -> 1.5 t (BAR 6 would be 1.0 t)
      expect(state.armorTonnage).toBe(1.5);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.terms.getWeightArmor).toBe(1.5);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      const exportedDoc = parseBlkOrThrow(exported.content!);
      expect(exportedDoc.armorType).toBe(51);
      expect(exportedDoc.barRating).toBe(6);

      const reimported = await importFwsOrThrow(exported.content!);
      expect(reimported.armor).toMatchObject({
        type: 'BAR',
        barRating: 6,
        barMaterialRating: 10,
      });
      const reopened = mapAerospaceDefinitionToState(reimported);
      expect(reopened.usesBarArmor).toBe(true);
      expect(reopened.barRating).toBe(6);
      expect(reopened.barMaterialRating).toBe(10);
      expect(reopened.armorTonnage).toBe(1.5);
    });

    it('preserves BAR 7 material (48) with absent barrating through import -> mapper -> editor mass -> BLK reimport', async () => {
      const blk = buildFwsBlk({
        armor_type: '48',
        armor_tech_rating: '3',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor?.type).toBe('BAR');
      expect(def.armor?.barRating).toBeUndefined();
      expect(def.armor?.barMaterialRating).toBe(7);

      const state = mapAerospaceDefinitionToState(def);
      expect(state.usesBarArmor).toBe(true);
      expect(state.barRating).toBeUndefined();
      expect(state.barMaterialRating).toBe(7);
      // BAR 7 Tech D = 0.045 t/pt -> 16 * 0.045 = 0.72 -> 1.0 t
      expect(state.armorTonnage).toBe(1);

      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.terms.getWeightArmor).toBe(1);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
      expect(exported.content).not.toContain('<barrating>');
      const exportedDoc = parseBlkOrThrow(exported.content!);
      expect(exportedDoc.armorType).toBe(48);
      expect(exportedDoc.barRating).toBeUndefined();

      const reimported = await importFwsOrThrow(exported.content!);
      expect(reimported.armor?.type).toBe('BAR');
      expect(reimported.armor?.barRating).toBeUndefined();
      expect(reimported.armor?.barMaterialRating).toBe(7);
    });

    it('derives BAR material from barrating when armor_type is omitted in native FWS BLK without adding barMaterialRating', async () => {
      const blk = buildFwsBlk({
        barrating: '7',
        armor_tech_rating: '3',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor).toMatchObject({
        type: 'BAR',
        barRating: 7,
      });
      expect(def.armor).not.toHaveProperty('barMaterialRating');

      const state = mapAerospaceDefinitionToState(def);
      expect(state.usesBarArmor).toBe(true);
      expect(state.barRating).toBe(7);
      expect(state.barMaterialRating).toBeUndefined();
      expect(state.armorTonnage).toBe(1);
    });

    it('omits barMaterialRating when BAR material equals explicit barrating (legacy canonical shape)', async () => {
      const blk = buildFwsBlk({
        armor_type: '48',
        barrating: '7',
        armor_tech_rating: '3',
        armor: '16\n0\n0\n0',
      });

      const def = await importFwsOrThrow(blk);
      expect(def.armor).toMatchObject({
        type: 'BAR',
        barRating: 7,
      });
      expect(def.armor).not.toHaveProperty('barMaterialRating');

      const state = mapAerospaceDefinitionToState(def);
      expect(state.usesBarArmor).toBe(true);
      expect(state.barRating).toBe(7);
      expect(state.barMaterialRating).toBeUndefined();
    });

    it('fails closed when both armor_type and barrating are missing on native FWS BLK', async () => {
      const blk = buildFwsBlk({});
      const result = await importBLKDefinition(blk);
      expect(result.success).toBe(false);
    });
  });

  describe('native handler FWS export fidelity (IConventionalFighter)', () => {
    it('preserves Commercial+barrating, BAR split, BAR-without-barrating, and omitted-armor_type+barrating on native FWS export', () => {
      const handler = new FixedWingSupportUnitHandler();

      // 1. Commercial (10) + barrating 5
      const commUnit = handler.parse(
        parseBlkOrThrow(
          buildFwsBlk({
            armor_type: '10',
            barrating: '5',
            armor: '24\n0\n0\n0',
          }),
        ),
      ).data!.unit;
      const commExport = exportAerospaceUnit(commUnit);
      expect(commExport.success).toBe(true);
      const commDoc = parseBlkOrThrow(commExport.content!);
      expect(commDoc.armorType).toBe(10);
      expect(commDoc.barRating).toBe(5);
      const commWeight = computeFixedWingSupportWeight(commDoc);
      expect(commWeight.available).toBe(true);
      if (commWeight.available) expect(commWeight.terms.getWeightArmor).toBe(1);

      // 2. BAR 10 (51) + barrating 6
      const splitUnit = handler.parse(
        parseBlkOrThrow(
          buildFwsBlk({
            armor_type: '51',
            barrating: '6',
            armor: '16\n0\n0\n0',
          }),
        ),
      ).data!.unit;
      const splitExport = exportAerospaceUnit(splitUnit);
      expect(splitExport.success).toBe(true);
      const splitDoc = parseBlkOrThrow(splitExport.content!);
      expect(splitDoc.armorType).toBe(51);
      expect(splitDoc.barRating).toBe(6);

      // 3. BAR 7 (48) without barrating
      const noBarUnit = handler.parse(
        parseBlkOrThrow(
          buildFwsBlk({
            armor_type: '48',
            armor: '16\n0\n0\n0',
          }),
        ),
      ).data!.unit;
      const noBarExport = exportAerospaceUnit(noBarUnit);
      expect(noBarExport.success).toBe(true);
      expect(noBarExport.content).not.toContain('<barrating>');
      expect(parseBlkOrThrow(noBarExport.content!).armorType).toBe(48);

      // 4. Omitted armor_type + barrating 7
      const impliedBarUnit = handler.parse(
        parseBlkOrThrow(
          buildFwsBlk({
            barrating: '7',
            armor: '16\n0\n0\n0',
          }),
        ),
      ).data!.unit;
      const impliedExport = exportAerospaceUnit(impliedBarUnit);
      expect(impliedExport.success).toBe(true);
      const impliedDoc = parseBlkOrThrow(impliedExport.content!);
      expect(impliedDoc.armorType).toBe(48);
      expect(impliedDoc.barRating).toBe(7);
    });
  });

  describe('legacy BAR state preservation, store mutations, duplication, and serialization identity', () => {
    it('preserves legacy BAR states (usesBarArmor omitted, STANDARD + barRating) in editor mass, serializer, and BLK export', () => {
      const legacy = {
        ...createDefaultAerospaceState({
          name: 'Legacy BAR FWS',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
          isConventional: true,
          isFixedWingSupport: true,
        }),
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
        barRating: 7,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 16,
          [AerospaceLocation.LEFT_WING]: 0,
          [AerospaceLocation.RIGHT_WING]: 0,
          [AerospaceLocation.AFT]: 0,
        },
      };
      expect(legacy.usesBarArmor).toBeUndefined();

      const mass = computeAerospaceEditorMass(legacy);
      expect(mass.available).toBe(true);
      if (!mass.available) return;
      expect(mass.document.armorType).toBe(48);
      expect(mass.terms.getWeightArmor).toBe(1);

      const exported = exportAerospaceUnit(legacy);
      expect(exported.success).toBe(true);
      const doc = parseBlkOrThrow(exported.content!);
      expect(doc.armorType).toBe(48);
      expect(doc.barRating).toBe(7);

      const serializedArmor = serializeAerospaceArmorIdentity(
        'STANDARD',
        legacy,
      );
      expect(serializedArmor).toEqual({ type: 'BAR', barRating: 7 });
    });

    it('updates FWS armor mode cleanly on store actions and retains usesBarArmor & barMaterialRating across duplicate', () => {
      const base = createDefaultAerospaceState({
        name: 'Store Mutator FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceFromFullState({
        ...base,
        usesBarArmor: true,
        barRating: 6,
        barMaterialRating: 10,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
      });

      const dupBar = duplicateAerospace(store.getState().id, 'Copy BAR')!;
      expect(dupBar.getState().usesBarArmor).toBe(true);
      expect(dupBar.getState().barRating).toBe(6);
      expect(dupBar.getState().barMaterialRating).toBe(10);

      // Selecting Commercial switches off BAR material and assigns BAR 5 (SVArmorTab.java:132-140)
      store.getState().setArmorType(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().usesBarArmor).toBe(false);
      expect(store.getState().barMaterialRating).toBeUndefined();
      expect(store.getState().barRating).toBe(5);

      // Editing protection barRating keeps Commercial non-BAR material
      store.getState().setSupportRating('barRating', 6);
      expect(store.getState().usesBarArmor).toBe(false);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().barRating).toBe(6);

      const dupNonBar = duplicateAerospace(store.getState().id, 'Copy Comm')!;
      expect(dupNonBar.getState().usesBarArmor).toBe(false);
      expect(dupNonBar.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(dupNonBar.getState().barRating).toBe(6);
      expect(dupNonBar.getState().barMaterialRating).toBeUndefined();

      // Setting barMaterialRating re-enables BAR material
      store.getState().setSupportRating('barMaterialRating', 8);
      expect(store.getState().usesBarArmor).toBe(true);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
      expect(store.getState().barMaterialRating).toBe(8);
      expect(store.getState().barRating).toBe(6);

      // Switching away from ConventionalFighter clears FWS BAR fields
      store.getState().setAerospaceSubType(AerospaceSubType.AEROSPACE_FIGHTER);
      expect(store.getState().usesBarArmor).toBeUndefined();
      expect(store.getState().barRating).toBeUndefined();
      expect(store.getState().barMaterialRating).toBeUndefined();
    });

    it('preserves non-BAR material, BAR split, and absent protection in serializeAerospaceArmorIdentity and aerospaceEditorSchema', () => {
      expect(
        serializeAerospaceArmorIdentity('COMMERCIAL', {
          isFixedWingSupport: true,
          usesBarArmor: false,
          barRating: 5,
        }),
      ).toEqual({ type: 'COMMERCIAL', barRating: 5 });

      expect(
        serializeAerospaceArmorIdentity('STANDARD', {
          isFixedWingSupport: true,
          usesBarArmor: false,
          barRating: 10,
        }),
      ).toEqual({ type: 'STANDARD', barRating: 10 });

      expect(
        serializeAerospaceArmorIdentity('STANDARD', {
          isFixedWingSupport: true,
          usesBarArmor: true,
          barRating: 6,
          barMaterialRating: 10,
        }),
      ).toEqual({ type: 'BAR', barRating: 6, barMaterialRating: 10 });

      expect(
        serializeAerospaceArmorIdentity('STANDARD', {
          isFixedWingSupport: true,
          usesBarArmor: true,
          barMaterialRating: 7,
        }),
      ).toEqual({ type: 'BAR', barRating: undefined, barMaterialRating: 7 });

      const base = createDefaultAerospaceState({
        name: 'Schema Probe',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const parsedEditor = aerospaceEditorSchema.parse({
        ...base,
        usesBarArmor: true,
        barRating: 6,
        barMaterialRating: 10,
        mounts: [],
      });
      expect(parsedEditor.usesBarArmor).toBe(true);
      expect(parsedEditor.barRating).toBe(6);
      expect(parsedEditor.barMaterialRating).toBe(10);
    });

    it('rejects invalid explicit barMaterialRating in editor mass and BLK export without falling back to barRating', () => {
      const base = createDefaultAerospaceState({
        name: 'Invalid Split FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceStore({
        ...base,
        usesBarArmor: true,
        barRating: 7,
        barMaterialRating: 11,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
      });

      const mass = computeAerospaceEditorMass(store.getState());
      expect(mass.available).toBe(false);

      const exported = exportAerospaceUnit(store.getState());
      expect(exported.success).toBe(false);
    });
  });
});
