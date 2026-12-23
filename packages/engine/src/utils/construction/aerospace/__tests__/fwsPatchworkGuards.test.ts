/**
 * Scoped regression and contract tests for honest unsupported handling of
 * unrepresentable FixedWingSupport patchwork armor across:
 * 1. Native BLK import (`importBLKDefinition`, `projectAerospaceBlkDefinition`)
 * 2. Native support patchwork extraction, mass, and validation
 *    (`extractSupportPatchworkArmor`, `parseFixedWingSupportBlk`,
 *     `computeFixedWingSupportWeight`, `validateFixedWingSupportSourceArmor`,
 *     `validateFixedWingSupport`, `validateAerospaceSource`,
 *     `FixedWingSupportUnitHandler`)
 * 3. Live editor mass projection and validation
 *    (`projectAerospaceEditorMassDocument`, `computeAerospaceEditorMass`,
 *     `validateFixedWingSupportEditorArmor`)
 * 4. Aerospace BLK export (`exportAerospaceUnit`)
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKFile.java:484-499,926-936,948-956` (`loadSVArmor` skips Nose `i=0`,
 *     iterates Wings/Body `i=4..5`, fails `getDataAsInt` on string `_armor_tech`,
 *     overwrites `armorTechLevel` with `sv.isClan()`; `getBlock` writes `[Nose, LW, RW, Aft]`)
 *   - `BLKFixedWingSupportFile.java:63-66,120-129` (reads `[Nose, RW, LW, Aft]`)
 *   - `FixedWingSupport.java:61-71`, `Entity.java:4600-4602` (`firstArmorIndex() == 0`)
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import fs from 'node:fs';
import path from 'node:path';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { projectAerospaceBlkDefinition } from '@/services/units/importBLKDefinition.aerospace';
import { BlkProjectionError } from '@/services/units/importBLKDefinition.helpers';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { projectAerospaceEditorMassDocument } from '@/utils/construction/aerospace/editorMassDocument';
import { validateFixedWingSupport } from '@/utils/construction/aerospace/fixedWingSupport';
import { parseFixedWingSupportBlk } from '@/utils/construction/aerospace/fixedWingSupportBlk';
import {
  validateFixedWingSupportEditorArmor,
  validateFixedWingSupportSourceArmor,
} from '@/utils/construction/aerospace/fixedWingSupportValidation';
import { computeFixedWingSupportWeight } from '@/utils/construction/aerospace/fixedWingSupportWeight';
import { validateAerospaceSource } from '@/utils/construction/aerospace/sourceValidation';
import { extractSupportPatchworkArmor } from '@/utils/construction/vehicle/supportPatchworkArmor';

const parser = new BlkParserService();
const fwsHandler = new FixedWingSupportUnitHandler();

const UNSUPPORTED_FWS_PATCHWORK_RE =
  /patchwork.*unsupported.*FixedWingSupport|unsupported.*FixedWingSupport.*patchwork/i;

function buildFwsBlkText(
  overrides: Readonly<Record<string, string | undefined>> = {},
): string {
  const tags: Record<string, string | undefined> = {
    BlockVersion: '1',
    Version: 'MAM0',
    UnitType: 'FixedWingSupport',
    Name: 'Patchwork Guard Probe',
    Model: 'PG-1',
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
    armor: '16\n8\n8\n8',
    'Body Equipment': 'Armored Chassis',
    ...overrides,
  };
  return Object.entries(tags)
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `<${key}>\n${value}\n</${key}>`)
    .join('\n\n');
}

function parseBlk(blkText: string): IBlkDocument {
  const parsed = parser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

function makeFwsEditorState(
  overrides: Partial<AerospaceState> = {},
): AerospaceState {
  return {
    ...createDefaultAerospaceState({
      id: 'fws-patchwork-guard',
      name: 'Patchwork Guard FWS',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    }),
    structuralTechRating: 3,
    engineTechRating: 3,
    fuelPoints: 10,
    armorAllocation: {
      [AerospaceLocation.NOSE]: 16,
      [AerospaceLocation.LEFT_WING]: 8,
      [AerospaceLocation.RIGHT_WING]: 8,
      [AerospaceLocation.AFT]: 8,
    },
    ...overrides,
  };
}

function loadCatalogAerospaceState(fileName: string): AerospaceState {
  const parsed = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/aerospace', fileName),
        'utf8',
      ),
    ),
  );
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace unit for ${fileName}`);
  }
  return mapAerospaceDefinitionToState(parsed);
}

beforeAll(() => {
  initializeUnitTypeHandlers();
});

describe('FixedWingSupport unrepresentable patchwork armor guards', () => {
  describe('1. Native BLK to editor import boundary', () => {
    it('fails closed cleanly without throwing on armor_type=7 FWS BLKs (4-arc, 6-arc with Wings/Body, BAR tags, or omitted tags)', async () => {
      const cases = [
        buildFwsBlkText({
          armor_type: '7',
          Nose_armor_type: '4',
          'Right Wing_armor_type': '0',
          'Left Wing_armor_type': '1',
          Aft_armor_type: '0',
        }),
        buildFwsBlkText({
          armor_type: '7',
          Nose_armor_type: '4',
          'Right Wing_barrating': '5',
          'Left Wing_armor_type': '1',
          'Left Wing_armor_tech': 'Clan',
          Aft_armor_type: '0',
          Wings_armor_type: '4',
          Body_armor_type: '23',
        }),
        buildFwsBlkText({
          armor_type: '7',
        }),
      ];

      for (const blk of cases) {
        const result = await importBLKDefinition(blk);
        expect(result.success).toBe(false);
        if (result.success) continue;
        expect(result.error.validationErrors?.join(' ')).toMatch(
          UNSUPPORTED_FWS_PATCHWORK_RE,
        );
      }
    });

    it('fails closed when per-location patchwork tags appear on an FWS BLK even if top-level armor_type is non-7 or omitted', async () => {
      const cases = [
        buildFwsBlkText({
          armor_type: '0',
          'Left Wing_armor_type': '4',
        }),
        buildFwsBlkText({
          armor_type: '10',
          'Right Wing_barrating': '5',
        }),
        buildFwsBlkText({
          barrating: '6',
          Wings_armor_type: '23',
        }),
        buildFwsBlkText({
          Nose_armor_type: '4',
        }),
      ];

      for (const blk of cases) {
        const result = await importBLKDefinition(blk);
        expect(result.success).toBe(false);
        if (result.success) continue;
        expect(result.error.validationErrors?.join(' ')).toMatch(
          UNSUPPORTED_FWS_PATCHWORK_RE,
        );
      }
    });

    it('throws BlkProjectionError if projectAerospaceBlkDefinition receives a synthetic FWS unit with armorTypeByArc', () => {
      const doc = parseBlk(buildFwsBlkText({ armor_type: '0' }));
      const parsed = fwsHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const syntheticUnit = {
        ...parsed.data.unit,
        armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
      };

      expect(() => projectAerospaceBlkDefinition(doc, syntheticUnit)).toThrow(
        BlkProjectionError,
      );
      expect(() => projectAerospaceBlkDefinition(doc, syntheticUnit)).toThrow(
        UNSUPPORTED_FWS_PATCHWORK_RE,
      );
    });
  });

  describe('2. Native support extraction, mass, and validation boundaries', () => {
    it('fails closed in extractSupportPatchworkArmor, parseFixedWingSupportBlk, and computeFixedWingSupportWeight', () => {
      const doc = parseBlk(
        buildFwsBlkText({
          armor_type: '7',
          Nose_armor_type: '4',
          'Right Wing_armor_type': '0',
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
        }),
      );

      const extracted = extractSupportPatchworkArmor(doc);
      expect(extracted.ok).toBe(false);
      if (!extracted.ok) {
        expect(extracted.reason).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
      }

      const parsedBlk = parseFixedWingSupportBlk(doc);
      expect(parsedBlk.ok).toBe(false);
      if (!parsedBlk.ok) {
        expect(parsedBlk.reason).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
      }

      const weight = computeFixedWingSupportWeight(doc);
      expect(weight.available).toBe(false);
      if (!weight.available) {
        expect(weight.reason).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
      }
    });

    it('fails closed in parseFixedWingSupportBlk and computeFixedWingSupportWeight on stray per-location patchwork tags with non-7 armor_type', () => {
      const doc = parseBlk(
        buildFwsBlkText({
          armor_type: '0',
          'Left Wing_barrating': '5',
        }),
      );

      const weight = computeFixedWingSupportWeight(doc);
      expect(weight.available).toBe(false);
      if (!weight.available) {
        expect(weight.reason).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
      }
    });

    it('reports unsupported patchwork diagnostic across source, direct, and handler validation while keeping legacy parse readable and preserving hull armor cap', () => {
      const overCapPatchwork = parseBlk(
        buildFwsBlkText({
          armor_type: '7',
          Nose_armor_type: '0',
          'Right Wing_armor_type': '4',
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
          armor: '20\n20\n10\n10', // 60 > 54 max for 50 t FWS
        }),
      );

      // Legacy handler parse stays readable without throwing or discarding armorType / armorTypeByArc
      const loaded = fwsHandler.parse(overCapPatchwork);
      expect(loaded.success).toBe(true);
      if (!loaded.success) return;
      expect(loaded.data.unit.armorType).toBe(7);
      expect(loaded.data.unit.armorTypeByArc).toEqual({
        NOSE: 0,
        RIGHT_WING: 4,
        LEFT_WING: 0,
        AFT: 0,
      });

      const sourceArmorErrs =
        validateFixedWingSupportSourceArmor(overCapPatchwork);
      expect(sourceArmorErrs).toContain(
        'Total armor (60) exceeds maximum (54)',
      );
      expect(sourceArmorErrs.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);

      const directErrs = validateFixedWingSupport(overCapPatchwork);
      expect(directErrs).toContain('Total armor (60) exceeds maximum (54)');
      expect(directErrs.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);

      const sourceErrs = validateAerospaceSource(overCapPatchwork);
      expect(sourceErrs.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);

      const handlerValidation = fwsHandler.validate(loaded.data.unit);
      expect(handlerValidation.isValid).toBe(false);
      expect(handlerValidation.errors).toContain(
        'Total armor (60) exceeds maximum (54)',
      );
      expect(handlerValidation.errors.join(' ')).toMatch(
        UNSUPPORTED_FWS_PATCHWORK_RE,
      );
    });

    it('reports unsupported patchwork in validateFixedWingSupportSourceArmor even when armor_type is non-7 but per-location tags exist', () => {
      const strayTagDoc = parseBlk(
        buildFwsBlkText({
          armor_type: '0',
          Body_armor_type: '23',
        }),
      );

      const errors = validateFixedWingSupportSourceArmor(strayTagDoc);
      expect(errors.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
    });
  });

  describe('3. Editor mass projection and editor validation boundaries', () => {
    it.each([
      [
        'explicit ArmorTypeEnum.PATCHWORK without armorTypeByArc',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.PATCHWORK,
          armorTypeByArc: undefined,
        },
        undefined,
      ],
      [
        'explicit ArmorTypeEnum.PATCHWORK with armorTypeByArc',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.PATCHWORK,
          armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
        undefined,
      ],
      [
        'legacy STANDARD + armorTypeByArc (usesBarArmor omitted)',
        {
          usesBarArmor: undefined,
          armorType: ArmorTypeEnum.STANDARD,
          barRating: undefined,
          armorTypeByArc: { NOSE: 0, RIGHT_WING: 4, LEFT_WING: 0, AFT: 0 },
        },
        undefined,
      ],
      [
        'BAR-flagged STANDARD + armorTypeByArc',
        {
          usesBarArmor: true,
          armorType: ArmorTypeEnum.STANDARD,
          barRating: 6,
          armorTechRating: 3,
          armorTypeByArc: { NOSE: 0, RIGHT_WING: 10, LEFT_WING: 10, AFT: 0 },
        },
        undefined,
      ],
      [
        'non-STANDARD (HARDENED) + armorTypeByArc',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.HARDENED,
          armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
        undefined,
      ],
      [
        'empty armorTypeByArc object',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.STANDARD,
          armorTypeByArc: {},
        },
        undefined,
      ],
      [
        'sourceOnly unedited armorTypeCode=7',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.STANDARD,
          armorTypeByArc: undefined,
        },
        { armorTypeCode: 7, baselineArmorType: ArmorTypeEnum.STANDARD },
      ],
    ] as const)(
      'projects unsupported patchwork without fabricating arcs or computing uniform mass for %s',
      (_label, stateOverrides, sourceOnly) => {
        const state = makeFwsEditorState(stateOverrides);
        const beforeArmorType = state.armorType;
        const beforeArmorTypeByArc =
          state.armorTypeByArc !== undefined
            ? { ...state.armorTypeByArc }
            : undefined;
        const beforeArmorAllocation = { ...state.armorAllocation };

        const projected = projectAerospaceEditorMassDocument(state, sourceOnly);
        expect(projected.verifier).toBe('TestSupportVehicle');
        expect(projected.gaps).toEqual([]);
        expect(projected.document?.armorType).toBe(7);
        expect(projected.document?.rawTags.armor_type).toBe('7');
        expect(
          Object.keys(projected.document?.rawTags ?? {}).filter((k) =>
            /_(?:armor_type|barrating|armor_tech)/i.test(k),
          ),
        ).toEqual([]);

        const mass = computeAerospaceEditorMass(state, { sourceOnly });
        expect(mass.available).toBe(false);
        if (!mass.available) {
          expect(mass.status).toBe('unsupported');
          expect(mass.reason).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
        }

        const validationErrors = validateFixedWingSupportEditorArmor(
          state,
          sourceOnly,
        );
        expect(validationErrors.join(' ')).toMatch(
          UNSUPPORTED_FWS_PATCHWORK_RE,
        );

        // Legacy fields preserved untouched
        expect(state.armorType).toBe(beforeArmorType);
        expect(state.armorTypeByArc).toEqual(beforeArmorTypeByArc);
        expect(state.armorAllocation).toEqual(beforeArmorAllocation);
      },
    );

    it('still reports unsupported patchwork in validateFixedWingSupportEditorArmor when Mixed chassis tech base is unknown (no projected document) or allocation is over cap', () => {
      const mixedOverCap = makeFwsEditorState({
        techBaseMode: TechBaseMode.MIXED,
        chassisTechBase: undefined,
        usesBarArmor: false,
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        armorAllocation: {
          [AerospaceLocation.NOSE]: 30,
          [AerospaceLocation.LEFT_WING]: 10,
          [AerospaceLocation.RIGHT_WING]: 10,
          [AerospaceLocation.AFT]: 10,
        },
      });

      const errors = validateFixedWingSupportEditorArmor(mixedOverCap);
      expect(errors).toContain('Total armor (60) exceeds maximum (54)');
      expect(errors.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
    });

    it('allows recovering to uniform FWS armor once armorTypeByArc is cleared and a uniform armor is selected', () => {
      const recovered = makeFwsEditorState({
        usesBarArmor: true,
        armorType: ArmorTypeEnum.STANDARD,
        barRating: 6,
        armorTechRating: 3,
        armorTypeByArc: undefined,
      });

      const mass = computeAerospaceEditorMass(recovered, {
        sourceOnly: {
          armorTypeCode: 7,
          baselineArmorType: ArmorTypeEnum.PATCHWORK,
        },
      });
      expect(mass.available).toBe(true);
    });
  });

  describe('4. BLK export boundary', () => {
    it.each([
      [
        'explicit ArmorTypeEnum.PATCHWORK',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.PATCHWORK,
          armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
      ],
      [
        'legacy STANDARD + armorTypeByArc',
        {
          usesBarArmor: undefined,
          armorType: ArmorTypeEnum.STANDARD,
          barRating: undefined,
          armorTypeByArc: { NOSE: 0, RIGHT_WING: 4, LEFT_WING: 0, AFT: 0 },
        },
      ],
      [
        'HARDENED + armorTypeByArc (must not silently drop armorTypeByArc)',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.HARDENED,
          armorTypeByArc: { NOSE: 4, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
      ],
      [
        'COMMERCIAL + armorTypeByArc (must not silently drop armorTypeByArc)',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.COMMERCIAL,
          barRating: 5,
          armorTypeByArc: { NOSE: 10, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        },
      ],
      [
        'empty armorTypeByArc object',
        {
          usesBarArmor: false,
          armorType: ArmorTypeEnum.STANDARD,
          armorTypeByArc: {},
        },
      ],
    ] as const)(
      'fails closed on FWS BLK export for %s without emitting spurious BAR errors',
      (_label, overrides) => {
        const state = makeFwsEditorState(overrides);
        const exported = exportAerospaceUnit(state);
        expect(exported.success).toBe(false);
        expect(exported.errors.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
        expect(exported.errors.join(' ')).not.toMatch(
          /requires a valid barRating/i,
        );
      },
    );

    it('fails closed on native IConventionalFighter FWS export when nativeDoc has per-location barrating tags even with non-7 armor_type', () => {
      const doc = parseBlk(
        buildFwsBlkText({
          armor_type: '0',
          'Left Wing_barrating': '5',
        }),
      );
      const parsed = fwsHandler.parse(doc);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const exported = exportAerospaceUnit(parsed.data.unit);
      expect(exported.success).toBe(false);
      expect(exported.errors.join(' ')).toMatch(UNSUPPORTED_FWS_PATCHWORK_RE);
    });
  });

  describe('5. Non-FWS patchwork and uniform FWS controls remain preserved', () => {
    it('preserves Nanook ASF patchwork in editor mass and pure-tech ASF patchwork in BLK export', () => {
      const nanook = loadCatalogAerospaceState(
        "Sangihe Shrike-Thrush 'Nanook'.json",
      );
      const mass = computeAerospaceEditorMass(nanook);
      expect(mass.available).toBe(true);
      if (mass.available) {
        expect(mass.terms.getWeightAllocatedArmor).toBe(5.5);
      }

      const purePatchworkAsf = {
        ...createDefaultAerospaceState({
          id: 'asf-patchwork-control',
          name: 'IS Patchwork ASF',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
        armorType: ArmorTypeEnum.PATCHWORK,
        armorTypeByArc: { NOSE: 19, RIGHT_WING: 0, LEFT_WING: 0, AFT: 0 },
        armorAllocation: {
          [AerospaceLocation.NOSE]: 16,
          [AerospaceLocation.LEFT_WING]: 16,
          [AerospaceLocation.RIGHT_WING]: 16,
          [AerospaceLocation.AFT]: 16,
        },
      };
      const exported = exportAerospaceUnit(purePatchworkAsf);
      expect(exported.success).toBe(true);
      expect(exported.content).toContain('<armor_type>\n7\n</armor_type>');
      expect(exported.content).toContain(
        '<Nose_armor_type>\n19\n</Nose_armor_type>',
      );
    });

    it('preserves uniform FWS BAR and non-BAR across import, mass, validation, and export', async () => {
      const blk = buildFwsBlkText({
        armor_type: '10',
        barrating: '5',
        armor: '11\n0\n0\n0',
      });
      const imported = await importBLKDefinition(blk);
      expect(imported.success).toBe(true);
      if (
        !imported.success ||
        !isDefinitionForFamily('aerospace', imported.data.definition)
      ) {
        return;
      }

      const state = mapAerospaceDefinitionToState(imported.data.definition);
      const mass = computeAerospaceEditorMass(state);
      expect(mass.available).toBe(true);
      if (mass.available) {
        expect(mass.terms.getWeightArmor).toBe(0.5);
      }

      expect(validateFixedWingSupportEditorArmor(state)).toEqual([]);

      const exported = exportAerospaceUnit(state);
      expect(exported.success).toBe(true);
    });
  });
});
