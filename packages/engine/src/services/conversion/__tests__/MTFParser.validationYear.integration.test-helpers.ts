import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importMTFDefinition } from '@/services/units/importMTFDefinition';
import { UnitLoaderService } from '@/services/units/unitLoaderService';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

import { MTFParserService } from '../MTFParserService';
import fidelityFixtures from './MTFParser.fidelity-sources.json';
import pinnedFixtures from './MTFParser.pinned-sources.json';

export function loadFixtureMtf(suffix: string): string {
  const row =
    fidelityFixtures.rows.find((entry) => entry.path.endsWith(suffix)) ??
    pinnedFixtures.rows.find((entry) => entry.path.endsWith(suffix));
  if (!row) {
    throw new Error(`Missing pinned MTF fixture: ${suffix}`);
  }
  return Buffer.from(row.base64, 'base64').toString('utf8');
}

export async function importLoadAndValidate(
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
  const introWarnings = validation.results
    .filter((rule) => rule.ruleId === 'VAL-BM-011')
    .flatMap((rule) => rule.warnings);
  const eraErrors = validation.results
    .filter((rule) => rule.ruleId === 'VAL-UNIV-011')
    .flatMap((rule) => rule.errors);
  return {
    parsed: parsed.unit,
    definition: imported.data.definition,
    state,
    projected,
    validation,
    introWarnings,
    eraErrors,
  };
}
