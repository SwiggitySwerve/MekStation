/**
 * End-to-end MTF failed-equipment runtime integration tests.
 *
 * Exercises the real native MTF import and editor-load validation pipeline:
 * MTFParserService.parse -> importMTFDefinition -> UnitLoaderService.mapToUnitState
 * -> projectMechValidation -> UnitValidationOrchestrator (VAL-UNIV-016).
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - loaders/MtfFile.java:544-552,803-810,939-1053,1189-1241,1735-1737,1883-1885
 * - units/QuadVee.java:65-91
 * - verifier/TestMek.java:763
 * - verifier/TestEntity.java:143-144,276-283,1624-1638
 * - verifier/TestXMLOption.java:66-68,79-80,168-175
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45,61-63
 *
 * Pinned mm-data fixtures (50f7efef0c9f775b0258f8283525ed4f906e1985):
 * loaded from committed MTFParser.{fidelity,pinned}-sources.json.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { UnitLoaderService } from '@/services/units/unitLoaderService';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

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

function appendWeaponSummaryLine(mtfText: string, weaponLine: string): string {
  const lines = mtfText.split(/\r?\n/);
  const weaponsIndex = lines.findIndex((line) =>
    /^Weapons:\s*\d+/i.test(line.trim()),
  );
  if (weaponsIndex < 0) {
    throw new Error('Weapons: header not found');
  }
  const countMatch = /^Weapons:\s*(\d+)/i.exec(lines[weaponsIndex].trim());
  const nextCount = Number(countMatch?.[1] ?? 0) + 1;
  lines[weaponsIndex] = `Weapons:${nextCount}`;
  let insertAt = weaponsIndex + 1;
  while (
    insertAt < lines.length &&
    lines[insertAt].trim() !== '' &&
    !lines[insertAt].trim().endsWith(':')
  ) {
    insertAt++;
  }
  lines.splice(insertAt, 0, weaponLine);
  return lines.join('\n');
}

async function importLoadAndValidateMtf(mtfText: string) {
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
  const validation = validateUnit(projected);
  const failedEquipmentErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-UNIV-016')
    .flatMap((rule) => rule.errors);
  const slotErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-UNIV-015')
    .flatMap((rule) => rule.errors);
  const armorErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-BM-013')
    .flatMap((rule) => rule.errors);
  return {
    parsed: parsed.unit,
    definition: imported.data.definition,
    state,
    projected,
    validation,
    failedEquipmentErrors,
    slotErrors,
    armorErrors,
  };
}

describe('MTF runtime failed-equipment integration', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  afterEach(() => {
    resetUnitValidationRules();
  });

  it.each([
    ['Atlas AS7-A.mtf', 'IS standard BattleMech'],
    ['Atlas AS7-D-DC.mtf', 'IS Command Console BattleMech'],
    ['Black Hawk (Nova) A.mtf', 'Clan OmniMech with (OMNIPOD) markers'],
    ['Boreas A.mtf', 'QuadVee with Conversion Gear & Tracks'],
    ['UrbanMech LAM S-UM-1XLA.mtf', 'LAM with Landing Gear & Avionics'],
    ['Scarecrow UCU-F4.mtf', 'Endo-Composite & Stealth markers'],
    ['Patron PTN-1 LoaderMech.mtf', 'IndustrialMech with Cargo'],
    ['Jabberwocky ConstructionMech JAW-66D.mtf', 'IndustrialMech'],
  ])(
    'produces zero failed-equipment errors on valid pinned MTF %s (%s)',
    async (fixtureName) => {
      const text = loadFixtureMtf(fixtureName);
      const { parsed, state, failedEquipmentErrors } =
        await importLoadAndValidateMtf(text);

      expect(parsed.mtfSource.failedEquipment).toBeUndefined();
      expect(state.failedEquipment).toBeUndefined();
      expect(failedEquipmentErrors).toEqual([]);
    },
  );

  it('preserves exact source name and fails VAL-UNIV-016 for an unknown critical-slot token on native MTF import + editor load', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const mutated = replaceFirstEmptyInSection(
      atlas,
      'Left Arm:',
      'ISUnknownProbeEquipment9999',
    );
    const { parsed, state, projected, validation, failedEquipmentErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(parsed.mtfSource.failedEquipment).toEqual([
      'ISUnknownProbeEquipment9999',
    ]);
    expect(state.failedEquipment).toEqual(['ISUnknownProbeEquipment9999']);
    expect(projected.failedEquipment).toEqual(['ISUnknownProbeEquipment9999']);
    expect(validation.isValid).toBe(false);
    expect(failedEquipmentErrors).toHaveLength(1);
    expect(failedEquipmentErrors[0].message).toBe(
      'Equipment that Failed to Load: ISUnknownProbeEquipment9999',
    );
  });

  it('respects true MtfFile critical-slot markers when stripping decorators on unknown tokens', async () => {
    const nova = loadFixtureMtf('Black Hawk (Nova) A.mtf');
    let mutated = replaceFirstEmptyInSection(
      nova,
      'Left Arm:',
      'ISUnknownPod9999 (OMNIPOD) (ARMORED)',
    );
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Left Arm:',
      'ISUnknownSized9999:SIZE:2.5',
    );
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Right Arm:',
      'ISUnknownRearSplit9999 (SPLIT) (R)',
    );
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Right Arm:',
      'ISUnknownFacing9999 (FL)',
    );
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Left Torso:',
      'ISUnknownCombined9999|CLERMediumLaser',
    );

    const { state, failedEquipmentErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(state.failedEquipment).toEqual([
      'ISUnknownPod9999',
      'ISUnknownSized9999',
      'ISUnknownRearSplit9999',
      'ISUnknownFacing9999',
      'ISUnknownCombined9999',
    ]);
    expect(failedEquipmentErrors.map((e) => e.actual)).toEqual([
      'ISUnknownPod9999',
      'ISUnknownSized9999',
      'ISUnknownRearSplit9999',
      'ISUnknownFacing9999',
      'ISUnknownCombined9999',
    ]);
  });

  it('ignores Weapons: summary-only unknown entries without failedEquipment or phantom slot errors (MtfFile.java:803-810)', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const mutated = appendWeaponSummaryLine(
      atlas,
      'ISUnknownSummaryOnly9999, Right Arm',
    );

    const { parsed, state, validation, failedEquipmentErrors, slotErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(parsed.mtfSource.failedEquipment).toBeUndefined();
    expect(state.failedEquipment).toBeUndefined();
    expect(
      state.equipment.some((item) =>
        item.equipmentId.toLowerCase().includes('unknownsummary'),
      ),
    ).toBe(false);
    expect(failedEquipmentErrors).toEqual([]);
    expect(slotErrors).toEqual([]);
    expect(validation.isValid).toBe(true);
  });

  it('preserves exact critical-slot name without duplicate or phantom slot errors when unknown appears in both Weapons: and critical slots', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const withCrit = replaceFirstEmptyInSection(
      atlas,
      'Right Arm:',
      'ISUnknownBothSites9999',
    );
    const mutated = appendWeaponSummaryLine(
      withCrit,
      'ISUnknownBothSites9999, Right Arm',
    );

    const { state, failedEquipmentErrors, slotErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(state.failedEquipment).toEqual(['ISUnknownBothSites9999']);
    expect(failedEquipmentErrors).toHaveLength(1);
    expect(failedEquipmentErrors[0].message).toBe(
      'Equipment that Failed to Load: ISUnknownBothSites9999',
    );
    expect(slotErrors).toEqual([]);
  });

  it('preserves and validates nocrit: entries without double-counting (MtfFile.java:1224-1241,1735-1737)', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const withKnownNoCrit = `${atlas}\nnocrit:SmartRoboticControlSystem:None\nnocrit:CLCASE:RT\n`;
    const knownRun = await importLoadAndValidateMtf(withKnownNoCrit);
    expect(knownRun.parsed.mtfSource.noCritLines).toEqual([
      'SmartRoboticControlSystem:None',
      'CLCASE:RT',
    ]);
    expect(knownRun.state.failedEquipment).toBeUndefined();
    expect(knownRun.failedEquipmentErrors).toEqual([]);

    const withUnknownNoCrit = `${atlas}\nnocrit:ISUnknownNoCrit9999:CT\nnocrit:ISUnknownNoCritBare\n`;
    const unknownRun = await importLoadAndValidateMtf(withUnknownNoCrit);
    expect(unknownRun.parsed.mtfSource.noCritLines).toEqual([
      'ISUnknownNoCrit9999:CT',
      'ISUnknownNoCritBare',
    ]);
    expect(unknownRun.state.failedEquipment).toEqual([
      'ISUnknownNoCrit9999',
      'ISUnknownNoCritBare',
    ]);
    expect(unknownRun.failedEquipmentErrors).toHaveLength(2);
    expect(unknownRun.failedEquipmentErrors.map((e) => e.message)).toEqual([
      'Equipment that Failed to Load: ISUnknownNoCrit9999',
      'Equipment that Failed to Load: ISUnknownNoCritBare',
    ]);
    expect(unknownRun.validation.isValid).toBe(false);

    // nocrit: with parentheses immediately following a location block must terminate
    // the location section cleanly and never leak into criticalSlots.
    const adjacentNoCrit = `${atlas.trimEnd()}\nnocrit:Claw (THB):RA\n`;
    const adjacentRun = await importLoadAndValidateMtf(adjacentNoCrit);
    expect(adjacentRun.parsed.mtfSource.noCritLines).toEqual(['Claw (THB):RA']);
    expect(
      Object.values(adjacentRun.parsed.criticalSlots).flat(),
    ).not.toContain('nocrit:Claw (THB):RA');
    expect(adjacentRun.state.failedEquipment).toEqual(['Claw (THB)']);
    expect(adjacentRun.failedEquipmentErrors).toEqual([]);
  });

  it('enforces exact case-sensitive Mek ignores across critical slots and nocrit: (UnitVerifierOptions.xml:43-45)', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    let exactIgnored = replaceFirstEmptyInSection(
      atlas,
      'Left Arm:',
      'CC Sensors',
    );
    exactIgnored = replaceFirstEmptyInSection(
      exactIgnored,
      'Right Arm:',
      'Claw (THB)',
    );
    exactIgnored = `${exactIgnored}\nnocrit:Command Console:HD\nnocrit:Dual Cockpit\n`;

    const ignoredRun = await importLoadAndValidateMtf(exactIgnored);
    expect(ignoredRun.state.failedEquipment).toEqual([
      'CC Sensors',
      'Claw (THB)',
      'Command Console',
      'Dual Cockpit',
    ]);
    expect(ignoredRun.failedEquipmentErrors).toEqual([]);
    expect(ignoredRun.validation.isValid).toBe(true);

    let caseVariants = replaceFirstEmptyInSection(
      atlas,
      'Left Arm:',
      'cc sensors',
    );
    caseVariants = `${caseVariants}\nnocrit:claw (thb):RA\n`;

    const variantRun = await importLoadAndValidateMtf(caseVariants);
    expect(variantRun.state.failedEquipment).toEqual([
      'cc sensors',
      'claw (thb)',
    ]);
    expect(variantRun.failedEquipmentErrors.map((e) => e.actual)).toEqual([
      'cc sensors',
      'claw (thb)',
    ]);
    expect(variantRun.validation.isValid).toBe(false);
  });

  it('does not flag known-identity unresolved-mass or uncataloged MegaMek equipment as failed', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    let mutated = replaceFirstEmptyInSection(
      atlas,
      'Left Arm:',
      'Cargo:SIZE:1.0',
    );
    mutated = replaceFirstEmptyInSection(mutated, 'Left Arm:', 'LAM Fuel Tank');
    mutated = replaceFirstEmptyInSection(mutated, 'Right Arm:', 'Ram Plate');
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Right Arm:',
      'ISFluidGun Ammo',
    );
    mutated = replaceFirstEmptyInSection(
      mutated,
      'Left Torso:',
      'ISPrototypeJumpJet',
    );

    const { parsed, state, failedEquipmentErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(parsed.mtfSource.failedEquipment).toBeUndefined();
    expect(state.failedEquipment).toBeUndefined();
    expect(failedEquipmentErrors).toEqual([]);
  });

  it('preserves existing VAL-BM-013 armor validation alongside VAL-UNIV-016 on mutated MTF', async () => {
    const atlas = loadFixtureMtf('Atlas AS7-A.mtf');
    const mutated = replaceFirstEmptyInSection(
      atlas.replace(/^HD armor:.*$/m, 'HD armor:10'),
      'Left Arm:',
      'ISUnknownProbeEquipment9999',
    );

    const { validation, failedEquipmentErrors, armorErrors } =
      await importLoadAndValidateMtf(mutated);

    expect(validation.isValid).toBe(false);
    expect(failedEquipmentErrors).toHaveLength(1);
    expect(armorErrors).toHaveLength(1);
  });

  it('flags unknown explicitly-placed editor JSON mounts while sparing known-identity items', () => {
    const loader = new UnitLoaderService();
    const unknownState = loader.mapToUnitState(
      {
        id: 'editor-unknown-json',
        chassis: 'Atlas',
        model: 'Custom',
        unitType: 'BattleMech',
        configuration: 'Biped',
        techBase: 'INNER_SPHERE',
        rulesLevel: 'STANDARD',
        year: 3050,
        tonnage: 100,
        engine: { type: 'FUSION', rating: 300 },
        gyro: { type: 'STANDARD' },
        cockpit: 'STANDARD',
        structure: { type: 'STANDARD' },
        armor: { type: 'STANDARD', allocation: { HEAD: 9 } },
        heatSinks: { type: 'SINGLE', count: 10 },
        movement: { walk: 3, jump: 0 },
        equipment: [
          {
            id: 'UnknownEditorMount9999',
            location: 'LEFT_ARM',
            slots: [4],
          },
          {
            id: 'LAM Fuel Tank',
            location: 'RIGHT_ARM',
            slots: [4],
          },
        ],
      },
      false,
    );

    expect(unknownState.failedEquipment).toEqual(['UnknownEditorMount9999']);
    const projected = projectMechValidation(unknownState, {
      totalStructuralWeight: 40,
      equipmentRegistryReady: getEquipmentRegistry().isReady(),
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    });
    initializeUnitValidationRules();
    const result = validateUnit(projected);
    const failedEquipErrors = result.results
      .filter((r) => r.ruleId === 'VAL-UNIV-016')
      .flatMap((r) => r.errors);
    expect(failedEquipErrors).toHaveLength(1);
    expect(failedEquipErrors[0].actual).toBe('UnknownEditorMount9999');
  });
});
