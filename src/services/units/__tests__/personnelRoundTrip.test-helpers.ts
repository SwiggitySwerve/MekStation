/** BLK readers, writers and save identities shared by the personnel round-trip suites. */

import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';

import {
  getBlkExportService,
  type ExportableBlkUnit,
} from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  isDefinitionForFamily,
  type UnitDefinitionForFamily,
} from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { Era } from '@/types/temporal/Era';

const blkParser = new BlkParserService();
export const blkExporter = getBlkExportService();

export function parseBlkOrThrow(blkText: string) {
  const parsed = blkParser.parse(blkText);
  if (!parsed.success) {
    throw new Error(`BLK parse failed: ${parsed.error.errors.join('; ')}`);
  }
  return parsed.data.document;
}

export function exportBlkOrThrow(unit: ExportableBlkUnit): string {
  const exported = blkExporter.export(unit);
  if (!exported.success || !exported.content) {
    throw new Error(`BLK export failed: ${exported.errors.join('; ')}`);
  }
  return exported.content;
}

export async function importBlkOrThrow<F extends UnitFamily>(
  blkText: string,
  family: F,
): Promise<UnitDefinitionForFamily<F>> {
  const imported = await importBLKDefinition(blkText);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  if (!isDefinitionForFamily(family, imported.data.definition)) {
    throw new Error(
      `Expected ${family} definition, got ${imported.data.definition.unitType}`,
    );
  }
  return imported.data.definition;
}

export async function reopenCustomDefinition<F extends UnitFamily>(
  saved: IUnitContract,
  family: F,
): Promise<UnitDefinitionForFamily<F>> {
  const loaded = await loadUnitDefinition(
    { read: async () => saved },
    { source: 'custom', family, id: saved.id },
  );
  if (!loaded.success) {
    throw new Error(`loadUnitDefinition reopen failed: ${loaded.error}`);
  }
  if (!isDefinitionForFamily(family, loaded.definition)) {
    throw new Error(
      `Expected reopened ${family} definition, got ${loaded.definition.unitType}`,
    );
  }
  return loaded.definition;
}

export const baIdentity = (state: BattleArmorState, id: string) => ({
  id,
  chassis: state.chassis,
  variant: state.model,
  era: Era.JIHAD,
});

export const infIdentity = (state: InfantryState, id: string) => ({
  id,
  chassis: state.chassis,
  variant: state.model,
  era: Era.JIHAD,
});
