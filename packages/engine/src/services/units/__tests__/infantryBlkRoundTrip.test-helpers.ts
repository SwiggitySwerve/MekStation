import fs from 'node:fs';
import path from 'node:path';

import {
  getBlkExportService,
  type ExportableBlkUnit,
} from '@/services/conversion/BlkExportServiceCore';
import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import { parseBlkOrThrow } from './parseBlk.test-helpers';

export { parseBlkOrThrow };

export const INFANTRY_DIR = 'public/data/units/infantry';
export const blkExporter = getBlkExportService();

export function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

export function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

export function detach(state: InfantryState, isModified = true): InfantryState {
  return {
    ...state,
    librarySource: undefined,
    isModified,
  };
}

export function exportBlkOrThrow(unit: ExportableBlkUnit): string {
  const result = blkExporter.export(unit);
  if (!result.success || !result.content) {
    throw new Error(`BLK export failed: ${result.errors.join('; ')}`);
  }
  return result.content;
}

export function fieldGunLines(
  doc: ReturnType<typeof parseBlkOrThrow>,
): readonly string[] {
  return parseBlkLineList(doc.rawTags['Field Guns Equipment']) ?? [];
}

export function trooperLines(
  doc: ReturnType<typeof parseBlkOrThrow>,
): readonly string[] {
  return parseBlkLineList(doc.rawTags['Troopers Equipment']) ?? [];
}

export async function importBlkOrThrow(blk: string): Promise<IUnitContract> {
  const imported = await importBLKDefinition(blk);
  if (!imported.success) {
    throw new Error(
      `importBLKDefinition failed: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return UnitContract.parse(imported.data.definition);
}
