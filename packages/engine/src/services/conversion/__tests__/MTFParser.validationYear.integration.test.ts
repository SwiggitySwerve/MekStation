/**
 * End-to-end MTF `original era:` + `validationYear` + edited custom design
 * integration tests.
 *
 * Exercises the full native pipeline:
 * MTFParserService.parse -> importMTFDefinition -> UnitLoaderService.mapToUnitState
 * -> projectMechValidation -> UnitValidationOrchestrator (VAL-UNIV-011 + VAL-BM-011)
 * as well as edited custom designs via createUnitStore and sparse compatibility.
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
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import {
  UnitLoaderService,
  parseUnit,
} from '@/services/units/unitLoaderService';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { createUnitStore } from '@/stores/useUnitStore';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums';
import { Era } from '@/types/temporal/Era';
import { getEditableUnitSnapshot } from '@/unit-editor/unitEditSnapshot';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';
import fidelityFixtures from './MTFParser.fidelity-sources.json';
import pinnedFixtures from './MTFParser.pinned-sources.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function loadFixtureMtf(suffix: string): string {
  const row =
    fidelityFixtures.rows.find((entry) => entry.path.endsWith(suffix)) ??
    pinnedFixtures.rows.find((entry) => entry.path.endsWith(suffix));
  if (!row) {
    throw new Error(`Missing pinned MTF fixture: ${suffix}`);
  }
  return Buffer.from(row.base64, 'base64').toString('utf8');
}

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

async function importLoadAndValidate(
  mtfText: string,
  options?: { campaignYear?: number; validationYear?: number },
) {
  const parsed = new MTFParserService().parse(mtfText);
  if (!parsed.success || !parsed.unit) {
    throw new Error(`MTF parse failed: ${parsed.errors.join('; ')}`);
  }
  const imported = await importMTFDefinition(mtfText);
  if (!imported.success) {
    throw new Error(
      `MTF import failed: ${imported.error.message} ${(imported.error.validationErrors ?? []).join('; ')}`,
    );
  }
  const state = new UnitLoaderService().mapToUnitState(
    imported.data.definition as never,
    false,
  );
  const projected = projectMechValidation(state, {
    totalStructuralWeight: 0,
    equipmentRegistryReady: getEquipmentRegistry().isReady(),
    equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
  });
  initializeUnitValidationRules();
  const validation = validateUnit(projected, options);
  const introErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-BM-011')
    .flatMap((rule) => rule.errors);
  const eraErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-UNIV-011')
    .flatMap((rule) => rule.errors);
  return {
    parsed: parsed.unit,
    definition: imported.data.definition,
    state,
    projected,
    validation,
    introErrors,
    eraErrors,
  };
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

  it('carries original era in edit snapshots and drafts without adding a year on legacy designs', async () => {
    const { state } = await importLoadAndValidate(
      loadFixtureMtf('Atlas AS7-A.mtf').trimEnd() + '\noriginal era:3052\n',
    );
    expect(getEditableUnitSnapshot(state).originalBuildYear).toBe(3052);
    const store = createUnitStore(state);
    const key = 'megamek-unit-' + state.id;
    try {
      store.getState().setYear(3070);
      const draft = JSON.parse(localStorage.getItem(key) ?? 'null');
      expect(draft.state).toMatchObject({
        originalBuildYear: 3052,
        year: 3070,
      });
    } finally {
      localStorage.removeItem(key);
    }
    const legacy = serializeCustomUnitState(
      { ...state, originalBuildYear: undefined },
      {
        id: 'atlas-legacy',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      },
    );
    expect(legacy).not.toHaveProperty('originalBuildYear');
    expect(new MTFExportService().export(legacy).content).not.toContain(
      'original era:',
    );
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
    expect(noOrig.introErrors).toContainEqual(
      expect.objectContaining({
        message: 'Medium X-Pulse Laser has intro date of 3057',
      }),
    );

    const origPass = await importLoadAndValidate(
      `${withXPulse.trimEnd()}\noriginal era: 3052\n`,
    );
    expect(origPass.parsed.mtfSource.originalBuildYear).toBe(3052);
    expect(origPass.state.originalBuildYear).toBe(3052);
    expect(origPass.projected.originalBuildYear).toBe(3052);
    expect(origPass.introErrors).toEqual([]);

    const origFail = await importLoadAndValidate(
      `${withXPulse.trimEnd()}\noriginal era:3051\n`,
    );
    expect(origFail.parsed.mtfSource.originalBuildYear).toBe(3051);
    expect(origFail.state.originalBuildYear).toBe(3051);
    expect(origFail.projected.originalBuildYear).toBe(3051);
    expect(origFail.introErrors).toContainEqual(
      expect.objectContaining({
        message: 'Medium X-Pulse Laser has intro date of 3057',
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
    expect(sentinelCampaign.introErrors).toEqual([]);
    expect(sentinelCampaign.validation.isValid).toBe(true);

    // Explicit validationYear < unit era (2954) does not make unit year illegal
    const explicitValidationOnly = await importLoadAndValidate(atlas, {
      validationYear: 2900,
    });
    expect(explicitValidationOnly.eraErrors).toEqual([]);
    expect(explicitValidationOnly.introErrors).toEqual([]);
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
    expect(failRun.introErrors).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology has intro date of 2849',
      }),
    );

    const passWithValidationYear = await importLoadAndValidate(
      nova.replace(/^era:.*$/m, 'era:2843'),
      { validationYear: 2844 },
    );
    expect(passWithValidationYear.eraErrors).toEqual([]);
    expect(
      passWithValidationYear.introErrors.some((e) =>
        e.message.includes('Omni'),
      ),
    ).toBe(false);
  });

  it('validates edited custom designs (Omni toggle, year edit, BOTH catalog mount, and preserved originalBuildYear)', async () => {
    initializeUnitValidationRules();
    const catalog = getEquipmentLookupService().getAllEquipment();

    // 1. Brand-new custom IS BattleMech edited to Omni + early year
    const customStore = createUnitStore(
      createDefaultUnitState({
        id: 'custom-omni-edit',
        name: 'Custom Omni',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
    );
    customStore.getState().setIsOmni(true);
    customStore.getState().setYear(3046);
    const projectedFail = projectMechValidation(customStore.getState(), {
      totalStructuralWeight: 20,
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
    });
    const resFail = validateUnit(projectedFail);
    expect(
      resFail.results.find((r) => r.ruleId === 'VAL-BM-011')?.errors,
    ).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology has intro date of 3052',
      }),
    );

    // Edit year to boundary 3047 -> Omni passes
    customStore.getState().setYear(3047);
    const projectedPass = projectMechValidation(customStore.getState(), {
      totalStructuralWeight: 20,
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
    });
    expect(
      validateUnit(projectedPass).results.find((r) => r.ruleId === 'VAL-BM-011')
        ?.passed,
    ).toBe(true);

    // 2. Custom Clan BattleMech mounting an official BOTH item (isbpod-registry, intro 3060)
    const bPodItem = catalog.find((item) => item.id === 'isbpod-registry');
    expect(bPodItem).toBeDefined();
    const clanStore = createUnitStore(
      createDefaultUnitState({
        id: 'custom-clan-both',
        name: 'Custom Clan BPod',
        tonnage: 50,
        techBase: TechBase.CLAN,
      }),
    );
    clanStore.getState().setYear(3054);
    clanStore.getState().addEquipment(bPodItem!);
    const projectedClan = projectMechValidation(clanStore.getState(), {
      totalStructuralWeight: 20,
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
    });
    expect(
      validateUnit(projectedClan).results.find((r) => r.ruleId === 'VAL-BM-011')
        ?.errors,
    ).toContainEqual(
      expect.objectContaining({
        message: 'Anti-BattleArmor Pods (B-Pods) has intro date of 3060',
      }),
    );
    // Raising validationYear to 3055 makes it pass without VAL-UNIV-011 issues
    const relaxedClan = validateUnit(projectedClan, { validationYear: 3055 });
    expect(
      relaxedClan.results.find((r) => r.ruleId === 'VAL-BM-011')?.passed,
    ).toBe(true);
    expect(
      relaxedClan.results.find((r) => r.ruleId === 'VAL-UNIV-011')?.errors ??
        [],
    ).toEqual([]);

    // 3. Loaded MTF with original era preserves originalBuildYear across store year/tech edits
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const loaded = await importLoadAndValidate(
      `${atlas.trimEnd()}\noriginal era:3056\n`,
    );
    const editStore = createUnitStore(loaded.state);
    editStore.getState().setYear(3050);
    editStore.getState().setTechBaseMode(TechBaseMode.MIXED);
    const editedProjected = projectMechValidation(editStore.getState(), {
      totalStructuralWeight: 40,
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
    });
    expect(editedProjected.introductionYear).toBe(3050);
    expect(editedProjected.originalBuildYear).toBe(3056);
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
