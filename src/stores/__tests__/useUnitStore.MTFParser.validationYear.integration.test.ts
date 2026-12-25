import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  loadFixtureMtf,
  importLoadAndValidate,
} from '@/services/conversion/__tests__/MTFParser.validationYear.integration.test-helpers';
import { MTFExportService } from '@/services/conversion/MTFExportService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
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

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

describe('MTF original era, validationYear, and custom design integration', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  afterEach(() => {
    resetUnitValidationRules();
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
      resFail.results.find((r) => r.ruleId === 'VAL-BM-011')?.warnings,
    ).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology exists from 3052, this design is from 3046',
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
        ?.warnings,
    ).toEqual([]);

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
        ?.warnings,
    ).toContainEqual(
      expect.objectContaining({
        message:
          'Anti-BattleArmor Pods (B-Pods) exists from 3060, this design is from 3054',
      }),
    );
    // Raising validationYear to 3055 makes it pass without VAL-UNIV-011 issues
    const relaxedClan = validateUnit(projectedClan, { validationYear: 3055 });
    expect(
      relaxedClan.results.find((r) => r.ruleId === 'VAL-BM-011')?.warnings,
    ).toEqual([]);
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
});
