/**
 * End-to-end MTF `original era:` + `validationYear` + edited custom design
 * integration tests.
 *
 * Exercises the full native pipeline:
 * MTFParserService.parse -> importMTFDefinition -> UnitLoaderService.mapToUnitState
 * -> projectMechValidation -> UnitValidationOrchestrator (VAL-UNIV-011 + VAL-BM-011)
 * and sparse compatibility. Edited custom designs through createUnitStore are in
 * src/stores/__tests__/useUnitStore.MTFParser.validationYear.integration.test.ts.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/MtfFile.java:161,335-341,1690-1693
 * - units/Entity.java:351,1774-1818,1876-1882,17365-17370,17917-17926
 * - verifier/TestEntity.java:90,291-293,301-314,1471-1622
 * - verifier/TestMek.java:769
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  UnitLoaderService,
  parseUnit,
} from '@/services/units/unitLoaderService';
import { resetUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';
import {
  loadFixtureMtf,
  importLoadAndValidate,
} from './MTFParser.validationYear.integration.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function replaceFirstEmptyInSection(
  mtfText: string,
  sectionHeader: string,
  replacement: string,
): string {
  const lines = mtfText.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line.trim() === sectionHeader);
  if (headerIndex < 0) {
    throw new Error(`Section not found: ${sectionHeader}`);
  }
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === '' || trimmed.endsWith(':')) break;
    if (trimmed === '-Empty-') {
      lines[i] = replacement;
      return lines.join('\n');
    }
  }
  throw new Error(`No -Empty- slot found in ${sectionHeader}`);
}

describe('MTF original era, validationYear, and custom design integration', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  afterEach(() => {
    resetUnitValidationRules();
  });

  it('retains the original build year independently of design edits through library and MTF round trips', async () => {
    const { state } = await importLoadAndValidate(
      loadFixtureMtf('Atlas AS7-A.mtf').trimEnd() + '\noriginal era:3052\n',
    );
    const edited = { ...state, year: 3070 };
    const saved = serializeCustomUnitState(edited, {
      id: 'atlas-year',
      chassis: state.chassis,
      variant: state.model,
      era: Era.DARK_AGE,
    });
    const admitted = parseUnit(JSON.parse(JSON.stringify(saved)));
    const reopened = new UnitLoaderService().mapToUnitState(admitted, false);
    expect(reopened.year).toBe(3070);
    expect(reopened.originalBuildYear).toBe(3052);
    const exported = new MTFExportService().export(saved);
    expect(exported.errors).toEqual([]);
    expect(exported.content).toContain('original era:3052');
    const parsed = new MTFParserService().parse(exported.content ?? '');
    expect(parsed.unit?.mtfSource.originalBuildYear).toBe(3052);
  });

  it('preserves positive original era through MTF parse -> import -> UnitState -> projection -> VAL-BM-011', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    // Mount 1-slot ISMediumXPulseLaser (intro 3057) on a 3051 design: fails without
    // original era, passes with original era:3052 (3057 <= 3052 + 5), fails with original era:3051.
    const withXPulse = replaceFirstEmptyInSection(
      atlas.replace(/^era:.*$/m, 'era:3051'),
      'Left Arm:',
      'ISMediumXPulseLaser',
    );

    const noOrig = await importLoadAndValidate(withXPulse);
    expect(noOrig.parsed.mtfSource.originalBuildYear).toBeUndefined();
    expect(noOrig.state.originalBuildYear).toBeUndefined();
    expect(noOrig.projected.originalBuildYear).toBeUndefined();
    expect(noOrig.introWarnings).toContainEqual(
      expect.objectContaining({
        message:
          'Medium X-Pulse Laser exists from 3057, this design is from 3051',
      }),
    );

    const origPass = await importLoadAndValidate(
      `${withXPulse.trimEnd()}\noriginal era: 3052\n`,
    );
    expect(origPass.parsed.mtfSource.originalBuildYear).toBe(3052);
    expect(origPass.state.originalBuildYear).toBe(3052);
    expect(origPass.projected.originalBuildYear).toBe(3052);
    expect(origPass.introWarnings).toEqual([]);

    const origFail = await importLoadAndValidate(
      `${withXPulse.trimEnd()}\noriginal era:3051\n`,
    );
    expect(origFail.parsed.mtfSource.originalBuildYear).toBe(3051);
    expect(origFail.state.originalBuildYear).toBe(3051);
    expect(origFail.projected.originalBuildYear).toBe(3051);
    expect(origFail.introWarnings).toContainEqual(
      expect.objectContaining({
        message:
          'Medium X-Pulse Laser exists from 3057, this design is from 3051',
      }),
    );
  });

  it.each(['original era:', 'original era:0', 'original era:-1'])(
    'accepts %s without setting originalBuildYear (MtfFile.java:335-341)',
    async (line) => {
      const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
      const run = await importLoadAndValidate(`${atlas.trimEnd()}\n${line}\n`);
      expect(run.parsed.mtfSource.originalBuildYear).toBeUndefined();
      expect(run.state.originalBuildYear).toBeUndefined();
      expect(run.projected.originalBuildYear).toBeUndefined();
    },
  );

  it('prevents campaignYear -1 rejection on valid Atlas AS7-A while preserving positive campaignYear and separate validationYear', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf'); // era:2954

    const sentinelCampaign = await importLoadAndValidate(atlas, {
      campaignYear: -1,
    });
    expect(sentinelCampaign.eraErrors).toEqual([]);
    expect(sentinelCampaign.introWarnings).toEqual([]);
    expect(sentinelCampaign.validation.isValid).toBe(true);

    // Explicit validationYear < unit era (2954) does not make unit year illegal
    const explicitValidationOnly = await importLoadAndValidate(atlas, {
      validationYear: 2900,
    });
    expect(explicitValidationOnly.eraErrors).toEqual([]);
    expect(explicitValidationOnly.introWarnings).toEqual([]);
    expect(explicitValidationOnly.validation.isValid).toBe(true);

    // Genuine positive campaignYear < unit era (2954) still fails VAL-UNIV-011
    const genuineCampaignEarly = await importLoadAndValidate(atlas, {
      campaignYear: 2900,
    });
    expect(genuineCampaignEarly.eraErrors).toHaveLength(1);
    expect(genuineCampaignEarly.validation.isValid).toBe(false);
  });

  it('validates Clan OmniMech intro year through native MTF load -> projection -> validation', async () => {
    const nova = loadFixtureMtf('Black Hawk (Nova) A.mtf');

    const failRun = await importLoadAndValidate(
      nova.replace(/^era:.*$/m, 'era:2843'),
    );
    expect(failRun.projected.isOmni).toBe(true);
    expect(failRun.introWarnings).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology exists from 2849, this design is from 2843',
      }),
    );

    const passWithValidationYear = await importLoadAndValidate(
      nova.replace(/^era:.*$/m, 'era:2843'),
      { validationYear: 2844 },
    );
    expect(passWithValidationYear.eraErrors).toEqual([]);
    expect(
      passWithValidationYear.introWarnings.some((e) =>
        e.message.includes('Omni'),
      ),
    ).toBe(false);
  });

  it('supports sparse serialized originalBuildYear without mtfSource in UnitLoaderService', () => {
    const loader = new UnitLoaderService();
    const state = loader.mapToUnitState(
      {
        id: 'sparse-rebuilt',
        chassis: 'Atlas',
        model: 'Rebuilt',
        unitType: 'BattleMech',
        configuration: 'Biped',
        techBase: 'INNER_SPHERE',
        rulesLevel: 'STANDARD',
        year: 3053,
        originalBuildYear: 3056,
        tonnage: 100,
        engine: { type: 'FUSION', rating: 300 },
        gyro: { type: 'STANDARD' },
        cockpit: 'STANDARD',
        structure: { type: 'STANDARD' },
        armor: { type: 'STANDARD', allocation: { HEAD: 9 } },
        heatSinks: { type: 'SINGLE', count: 10 },
        movement: { walk: 3, jump: 0 },
        equipment: [],
      },
      false,
    );
    expect(state.originalBuildYear).toBe(3056);
    const projected = projectMechValidation(state, {
      totalStructuralWeight: 40,
      equipmentRegistryReady: false,
      equipmentCatalog: [],
    });
    expect(projected.originalBuildYear).toBe(3056);
  });
});
